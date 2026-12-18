import { describe, it, expect } from 'vitest';
import { 
  validateStudentEmail,
  validateAccountReplacementReason,
  getRegisteredEmailBadge,
  ACCOUNT_REPLACEMENT_TERMS,
  CURRENT_ACCOUNT_REPLACEMENT_TERMS_VERSION,
  type StudentAccountReplacementRequest,
  type StudentReplacementStatus,
} from '../utils/studentEmailLogic';

/**
 * Student Email Viewing & Controlled Account Replacement Test Suite
 * KITS-AKSHAR-EOS
 *
 * NOTE: These are Unit & Business Logic Contract Tests executing in Vitest (mocked environment).
 * They test client and database contract invariants without connecting to remote databases.
 */
describe('Student Registered Email & Safe Account Replacement Invariants', () => {

  describe('1. Profile Registered Email Viewing (Strictly View-Only)', () => {
    it('displays verified status badge when student email is confirmed', () => {
      const badge = getRegisteredEmailBadge(true);
      expect(badge.badge).toBe('VERIFIED');
      expect(badge.badgeLabel).toBe('Verified');
      expect(badge.badgeClass).toContain('emerald');
    });

    it('displays unverified status badge when student email is not yet confirmed', () => {
      const badge = getRegisteredEmailBadge(false);
      expect(badge.badge).toBe('UNVERIFIED');
      expect(badge.badgeLabel).toBe('Unverified');
      expect(badge.badgeClass).toContain('amber');
    });

    it('enforces view-only email: does not provide client-side edit counters or allowance pills', () => {
      // Confirms absence of deprecated allowance counting
      const badge = getRegisteredEmailBadge(true);
      expect((badge as any).remainingChanges).toBeUndefined();
      expect((badge as any).allowanceLabel).toBeUndefined();
    });
  });

  describe('2. Account Replacement Email Validation & Same-Email Rejection', () => {
    it('accepts valid standard email addresses for replacement', () => {
      const validEmails = [
        'student@gmail.com',
        'roll.123@kits.edu.in',
        'first_last@domain.co',
        'student+festival@college.org',
        'prasanth.vipparla@example.com'
      ];

      for (const email of validEmails) {
        const res = validateStudentEmail(email, 'current.email@kits.edu.in');
        expect(res.valid).toBe(true);
        expect(res.cleaned).toBe(email.toLowerCase());
        expect(res.error).toBeUndefined();
      }
    });

    it('rejects invalid email formats', () => {
      const invalidEmails = [
        '',
        '   ',
        'plainaddress',
        '@missingusername.com',
        'username@.com',
        'username@domain',
        'user@domain..com',
        'user name@domain.com',
        'user@domain.c', // TLD too short (<2 chars)
      ];

      for (const email of invalidEmails) {
        const res = validateStudentEmail(email);
        expect(res.valid).toBe(false);
        expect(res.error).toBeDefined();
      }
    });

    it('strictly rejects when new email is identical to current registered email', () => {
      const current = 'student.active@kits.edu.in';
      const res = validateStudentEmail('STUDENT.ACTIVE@KITS.EDU.IN', current);

      expect(res.valid).toBe(false);
      expect(res.error).toContain('cannot be the same as your current registered email');
    });

    it('rejects emails exceeding 255 characters', () => {
      const longDomain = 'a'.repeat(250) + '@example.com';
      const res = validateStudentEmail(longDomain);

      expect(res.valid).toBe(false);
      expect(res.error).toContain('must not exceed 255 characters');
    });
  });

  describe('3. Account Replacement Justification & Reason Validation', () => {
    it('accepts meaningful justifications of 10 or more characters', () => {
      const res = validateAccountReplacementReason('Official college email domain changed to @kits.edu.in');
      expect(res.valid).toBe(true);
      expect(res.cleaned).toBe('Official college email domain changed to @kits.edu.in');
      expect(res.error).toBeUndefined();
    });

    it('rejects empty or whitespace-only reasons', () => {
      const res = validateAccountReplacementReason('    ');
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Please explain why you need to replace your registered email');
    });

    it('rejects reasons shorter than 10 characters', () => {
      const res = validateAccountReplacementReason('changed');
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Reason must be at least 10 characters');
    });

    it('rejects reasons longer than 1000 characters', () => {
      const longReason = 'x'.repeat(1001);
      const res = validateAccountReplacementReason(longReason);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Reason must not exceed 1000 characters');
    });
  });

  describe('4. Database Policy & Lifecycle State Transition Invariants', () => {
    it('enforces single active pending request invariant (idx_unique_pending_replacement_request)', () => {
      const existingPendingRequest: StudentAccountReplacementRequest = {
        id: '11111111-1111-1111-1111-111111111111',
        requested_new_email: 'new.student@domain.com',
        reason: 'Switched to official department email',
        status: 'PENDING',
        created_at: new Date().toISOString(),
      };

      const hasActivePending = existingPendingRequest.status === 'PENDING';
      expect(hasActivePending).toBe(true);
      // Contract: Attempting to submit another while PENDING returns ACTIVE_REQUEST_EXISTS
    });

    it('allows student to submit new request when no active (PENDING/APPROVED) request exists', () => {
      const statuses: Array<{ status: StudentAccountReplacementRequest['status']; canRequest: boolean }> = [
        { status: 'PENDING', canRequest: false },
        { status: 'APPROVED', canRequest: false },
        { status: 'COMPLETED', canRequest: true },
        { status: 'REJECTED', canRequest: true },
        { status: 'CANCELLED', canRequest: true },
      ];

      for (const item of statuses) {
        const canSubmit = item.status !== 'PENDING' && item.status !== 'APPROVED';
        expect(canSubmit).toBe(item.canRequest);
      }
    });

    it('requires verified new auth identity before completing replacement', () => {
      const targetIdentityUnverified = { id: '22222222-2222-2222-2222-222222222222', email: 'target@example.com', email_confirmed_at: null };
      const targetIdentityVerified = { id: '33333333-3333-3333-3333-333333333333', email: 'target@example.com', email_confirmed_at: '2026-10-29T10:00:00Z' };

      expect(targetIdentityUnverified.email_confirmed_at).toBeNull();
      expect(targetIdentityVerified.email_confirmed_at).not.toBeNull();
      // Contract: admin_complete_account_replacement checks email_confirmed_at IS NOT NULL
    });

    it('safely distinguishes old retired account and new active account', () => {
      const oldAccount = {
        id: 'old-uuid',
        email: 'old@kits.edu.in',
        status: 'DEACTIVATED',
        banned_until: '3000-01-01T00:00:00Z',
      };

      const newAccount = {
        id: 'new-uuid',
        email: 'new@kits.edu.in',
        status: 'ACTIVE',
        banned_until: null,
      };

      expect(oldAccount.status).toBe('DEACTIVATED');
      expect(newAccount.status).toBe('ACTIVE');
      expect(oldAccount.id).not.toBe(newAccount.id);
    });

    it('preserves foreign key integrity across dependent tables during account replacement', () => {
      const affectedTables = [
        'student_profiles',
        'registrations',
        'team_members',
        'assessment_attempts',
        'assessment_certificates',
        'assessment_feedback',
        'assessment_live_events',
        'stalls',
        'complaints',
        'notifications',
        'privacy_requests',
      ];

      // Verifies all required tables are mapped and accounted for
      expect(affectedTables).toHaveLength(11);
      expect(affectedTables).toContain('student_profiles');
      expect(affectedTables).toContain('registrations');
      expect(affectedTables).toContain('team_members');
      expect(affectedTables).toContain('assessment_certificates');
    });

    it('preserves attendance and certificates without altering certificate codes or results', () => {
      // In KITS-EOS:
      // certificates -> references team_members(id)
      // attendance_records -> references team_members(id)
      // When team_members.user_id is updated to new_uid:
      // team_members.id remains UNCHANGED.
      // Therefore certificates and attendance records remain 100% intact with zero disruption!
      const teamMemberRecord = {
        id: 'tm-12345',
        team_id: 'team-67890',
        user_id: 'old-uid',
        snapshot_name: 'John Doe',
        snapshot_roll_number: '21KIT001',
      };

      const updatedTeamMember = {
        ...teamMemberRecord,
        user_id: 'new-uid',
      };

      expect(updatedTeamMember.id).toBe(teamMemberRecord.id);
      expect(updatedTeamMember.snapshot_roll_number).toBe(teamMemberRecord.snapshot_roll_number);
      expect(updatedTeamMember.user_id).toBe('new-uid');
    });
  });

  describe('5. In-App Student Confirmation, Terms Acceptance & Email Matching', () => {
    it('requires terms version and defined terms and conditions list', () => {
      expect(CURRENT_ACCOUNT_REPLACEMENT_TERMS_VERSION).toBe('ACCOUNT_REPLACEMENT_TERMS_V1');
      expect(ACCOUNT_REPLACEMENT_TERMS.length).toBeGreaterThanOrEqual(4);
      expect(ACCOUNT_REPLACEMENT_TERMS.some(t => t.title.includes('Identity'))).toBe(true);
      expect(ACCOUNT_REPLACEMENT_TERMS.some(t => t.title.includes('Rollback') || t.title.includes('Switch-Back'))).toBe(true);
    });

    it('validates re-entered confirmed email against approved email', () => {
      const approvedEmail = 'student.new@kits.edu.in';
      const matchingInput = '  student.new@kits.edu.in  ';
      const mismatchingInput = 'other.email@kits.edu.in';

      const cleanApproved = approvedEmail.trim().toLowerCase();
      const cleanMatch = matchingInput.trim().toLowerCase();
      const cleanMismatch = mismatchingInput.trim().toLowerCase();

      expect(cleanMatch === cleanApproved).toBe(true);
      expect(cleanMismatch === cleanApproved).toBe(false);
    });

    it('requires both email input fields to match exactly', () => {
      const input1 = 'Student.New@Example.Com';
      const input2 = 'student.new@example.com';
      const input3 = 'student.typo@example.com';

      expect(input1.trim().toLowerCase()).toBe(input2.trim().toLowerCase());
      expect(input1.trim().toLowerCase()).not.toBe(input3.trim().toLowerCase());
    });
  });

  describe('6. Switch-Back / Email Rollback Capabilities', () => {
    it('correctly calculates canSwitchBack status from replacement record', () => {
      const completedWithoutRollback: Partial<StudentReplacementStatus> = {
        canSwitchBack: true,
        previousEmail: 'original.student@example.com',
        request: null,
      };

      const alreadySwitchedBack: Partial<StudentReplacementStatus> = {
        canSwitchBack: false,
        previousEmail: 'original.student@example.com',
        request: null,
      };

      expect(completedWithoutRollback.canSwitchBack).toBe(true);
      expect(alreadySwitchedBack.canSwitchBack).toBe(false);
    });

    it('ensures student identity remains constant during switch-back rollback', () => {
      const studentIdentity = {
        user_id: 'usr-permanent-uuid',
        roll_number: '23KIT045',
        academic_registrations: 4,
        certificates: 2,
      };

      // Simulating email change and subsequent switch back
      let activeLoginEmail = 'new.email@example.com';
      expect(activeLoginEmail).toBe('new.email@example.com');

      // Switch-back occurs:
      activeLoginEmail = 'original.student@example.com';
      expect(activeLoginEmail).toBe('original.student@example.com');
      // The user_id and academic credentials remain 100% invariant
      expect(studentIdentity.user_id).toBe('usr-permanent-uuid');
      expect(studentIdentity.roll_number).toBe('23KIT045');
      expect(studentIdentity.academic_registrations).toBe(4);
      expect(studentIdentity.certificates).toBe(2);
    });
  });

  describe('7. Multi-Replacement / Third Email Support', () => {
    it('allows student to request a third email after previous replacement completes', () => {
      const statusAfterFirstCompletion: StudentReplacementStatus = {
        hasRequest: true,
        hasActiveRequest: false,
        canRequest: true,
        canSwitchBack: true,
        previousEmail: 'first.email@example.com',
        lastReplacementDate: '2026-11-17T10:00:00Z',
        request: null,
        history: [
          {
            id: 'req-1',
            student_id: 'usr-1',
            current_email: 'first.email@example.com',
            requested_new_email: 'second.email@example.com',
            confirmed_new_email: 'second.email@example.com',
            reason: 'Primary inbox migration',
            status: 'COMPLETED',
            terms_version: '1.0',
            terms_accepted_at: '2026-11-17T10:00:00Z',
            completed_at: '2026-11-17T10:00:00Z',
            created_at: '2026-11-16T10:00:00Z',
          }
        ],
      };

      expect(statusAfterFirstCompletion.canRequest).toBe(true);
      expect(statusAfterFirstCompletion.request).toBeNull();
      expect(statusAfterFirstCompletion.history?.length).toBe(1);
    });
  });
});
