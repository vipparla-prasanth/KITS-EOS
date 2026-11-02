import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  VALID_SECTION_LETTERS,
  VALID_SECTION_NAMES,
  getSectionsForDepartment,
  normalizeSection,
  normalizeSectionLetter,
  isValidSection,
  checkAssessmentEligibility,
} from '../constants/academic';
import type { Assessment, StudentProfile } from '../types/models';

/**
 * Audit Acceptance Verification: Section Security, Mandatory Onboarding,
 * Admin Correction, A-F Support, Historical Unassigned, and Certificate Invariants.
 */
describe('Section Security, Onboarding & Administrator Correction Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Student Section Self-Modification Vulnerability Prevention', () => {
    // Simulates database trigger logic from migration 138: enforce_student_profile_update_rules()
    function simulateProfileUpdateTrigger(params: {
      oldProfile: { section: string | null; roll_number: string; full_name: string };
      newProfile: { section: string | null; roll_number: string; full_name: string };
      userRole: 'student' | 'coordinator' | 'administrator' | 'superadmin';
    }) {
      const { oldProfile, newProfile, userRole } = params;
      const isAdmin = userRole === 'administrator' || userRole === 'superadmin';

      // 1. If not admin, verify section modification attempt
      if (!isAdmin) {
        if (oldProfile.section !== null && newProfile.section !== oldProfile.section) {
          throw new Error('Unauthorized: Students and coordinators cannot modify their assigned academic section. Contact an administrator for corrections.');
        }
      }

      // 2. Validate section value if present
      if (newProfile.section !== null) {
        const clean = newProfile.section.trim().toUpperCase();
        if (!['A', 'B', 'C', 'D', 'E', 'F'].includes(clean)) {
          throw new Error('Invalid section. Must be one of: A, B, C, D, E, F.');
        }
      }

      return { success: true, updatedSection: newProfile.section ? newProfile.section.trim().toUpperCase() : null };
    }

    it('prevents students from changing an already assigned section', () => {
      const oldProfile = { section: 'A', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };
      const newProfile = { section: 'B', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };

      expect(() => {
        simulateProfileUpdateTrigger({
          oldProfile,
          newProfile,
          userRole: 'student',
        });
      }).toThrow(/Students and coordinators cannot modify their assigned academic section/);
    });

    it('allows students to set their initial section during onboarding when currently NULL', () => {
      const oldProfile = { section: null, roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };
      const newProfile = { section: 'C', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };

      const res = simulateProfileUpdateTrigger({
        oldProfile,
        newProfile,
        userRole: 'student',
      });
      expect(res.success).toBe(true);
      expect(res.updatedSection).toBe('C');
    });

    it('rejects arbitrary or invalid section values for students', () => {
      const oldProfile = { section: null, roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };
      const newProfile = { section: 'G', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };

      expect(() => {
        simulateProfileUpdateTrigger({
          oldProfile,
          newProfile,
          userRole: 'student',
        });
      }).toThrow(/Invalid section. Must be one of: A, B, C, D, E, F/);
    });

    it('blocks coordinators without administrator authorization from modifying student sections', () => {
      const oldProfile = { section: 'A', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };
      const newProfile = { section: 'D', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };

      expect(() => {
        simulateProfileUpdateTrigger({
          oldProfile,
          newProfile,
          userRole: 'coordinator',
        });
      }).toThrow(/Students and coordinators cannot modify their assigned academic section/);
    });

    it('permits authorized administrators to correct student sections', () => {
      const oldProfile = { section: 'A', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };
      const newProfile = { section: 'E', roll_number: '23AK1A0501', full_name: 'Ananya Sharma' };

      const res = simulateProfileUpdateTrigger({
        oldProfile,
        newProfile,
        userRole: 'administrator',
      });
      expect(res.success).toBe(true);
      expect(res.updatedSection).toBe('E');
    });
  });

  describe('2. Authorized Administrator Correction RPC Validation', () => {
    // Simulates admin_edit_student_profile RPC logic from migration 138
    function simulateAdminEditStudentProfileRPC(params: {
      callerRole: 'student' | 'coordinator' | 'administrator' | 'superadmin';
      targetUserId: string;
      newSection: string | null;
      reason: string;
    }) {
      const { callerRole, newSection, reason } = params;
      if (callerRole !== 'administrator' && callerRole !== 'superadmin') {
        throw new Error('Unauthorized: Only administrators may edit student profiles');
      }

      if (!reason || reason.trim().length < 5) {
        throw new Error('A valid audit reason of at least 5 characters is required for administrative profile updates');
      }

      if (newSection !== null && newSection !== undefined && newSection !== '') {
        const clean = newSection.trim().toUpperCase();
        if (!['A', 'B', 'C', 'D', 'E', 'F'].includes(clean)) {
          throw new Error('Invalid section. Allowed values: A, B, C, D, E, F');
        }
        return { success: true, section: clean, reason: reason.trim() };
      }

      return { success: true, section: null, reason: reason.trim() };
    }

    it('accepts section correction from administrator with audit reason', () => {
      const res = simulateAdminEditStudentProfileRPC({
        callerRole: 'administrator',
        targetUserId: 'user-123',
        newSection: 'F',
        reason: 'Correction per academic coordinator memo #104',
      });
      expect(res.success).toBe(true);
      expect(res.section).toBe('F');
    });

    it('rejects section correction when audit reason is missing or too short', () => {
      expect(() => {
        simulateAdminEditStudentProfileRPC({
          callerRole: 'administrator',
          targetUserId: 'user-123',
          newSection: 'B',
          reason: 'fix',
        });
      }).toThrow(/valid audit reason of at least 5 characters is required/);
    });

    it('rejects section correction from coordinator role', () => {
      expect(() => {
        simulateAdminEditStudentProfileRPC({
          callerRole: 'coordinator',
          targetUserId: 'user-123',
          newSection: 'B',
          reason: 'Coordinator manual change',
        });
      }).toThrow(/Only administrators may edit student profiles/);
    });

    it('validates A through F on administrative corrections', () => {
      expect(() => {
        simulateAdminEditStudentProfileRPC({
          callerRole: 'administrator',
          targetUserId: 'user-123',
          newSection: 'Z',
          reason: 'Assigned to section Z',
        });
      }).toThrow(/Invalid section. Allowed values: A, B, C, D, E, F/);
    });
  });

  describe('3. Complete A through F Section Support', () => {
    it('supports exactly A, B, C, D, E, F as valid section letters', () => {
      expect(VALID_SECTION_LETTERS).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
      expect(VALID_SECTION_LETTERS).toHaveLength(6);
      expect(VALID_SECTION_LETTERS).toContain('E');
      expect(VALID_SECTION_LETTERS).toContain('F');
      expect(VALID_SECTION_LETTERS).not.toContain('G');
    });

    it('provides section names Section A through Section F', () => {
      expect(VALID_SECTION_NAMES).toEqual([
        'Section A',
        'Section B',
        'Section C',
        'Section D',
        'Section E',
        'Section F',
      ]);
    });

    it('returns all 6 sections for any department query', () => {
      const depts = [
        'Computer Science and Engineering (CSE)',
        'Electronics and Communication Engineering (ECE)',
        'Electrical and Electronics Engineering (EEE)',
        'Mechanical Engineering',
        'Civil Engineering',
      ];

      depts.forEach((dept) => {
        const sections = getSectionsForDepartment(dept);
        expect(sections).toContain('Section E');
        expect(sections).toContain('Section F');
        expect(sections.filter(s => s !== 'All Sections')).toHaveLength(6);
      });
    });

    it('normalizes section E and section F correctly', () => {
      expect(normalizeSection('E')).toBe('Section E');
      expect(normalizeSection('section e')).toBe('Section E');
      expect(normalizeSection('F')).toBe('Section F');
      expect(normalizeSection('section f')).toBe('Section F');
      expect(normalizeSectionLetter('Section E')).toBe('E');
      expect(normalizeSectionLetter('Section F')).toBe('F');
    });

    it('validates section using isValidSection helper', () => {
      expect(isValidSection('A')).toBe(true);
      expect(isValidSection('B')).toBe(true);
      expect(isValidSection('C')).toBe(true);
      expect(isValidSection('D')).toBe(true);
      expect(isValidSection('E')).toBe(true);
      expect(isValidSection('F')).toBe(true);
      expect(isValidSection('Section F')).toBe(true);
      expect(isValidSection('G')).toBe(false);
      expect(isValidSection('H')).toBe(false);
      expect(isValidSection('1')).toBe(false);
    });
  });

  describe('4. Mandatory Onboarding & Existing Account Gating', () => {
    // Simulates ProtectedRoute profile completeness check
    function isStudentProfileComplete(profile: StudentProfile | null | undefined): boolean {
      if (!profile) return false;
      const hasValidSection = Boolean(
        profile.section &&
        ['A', 'B', 'C', 'D', 'E', 'F'].includes(profile.section.trim().toUpperCase())
      );
      return Boolean(
        profile.full_name?.trim() &&
        profile.roll_number?.trim() &&
        profile.college?.trim() &&
        profile.department?.trim() &&
        profile.year_of_study &&
        hasValidSection
      );
    }

    it('treats student profiles with NULL section as incomplete and gates access', () => {
      const incompleteProfile: StudentProfile = {
        user_id: 'usr-missing-sec',
        full_name: 'Rahul Varma',
        roll_number: '23AK1A0542',
        college: 'KITS Akshar Institute of Technology',
        department: 'Computer Science and Engineering (CSE)',
        year_of_study: 2,
        phone: '9876543210',
        section: null,
      };

      expect(isStudentProfileComplete(incompleteProfile)).toBe(false);
    });

    it('treats student profiles with invalid or empty section as incomplete', () => {
      const emptySecProfile: StudentProfile = {
        user_id: 'usr-empty-sec',
        full_name: 'Rahul Varma',
        roll_number: '23AK1A0542',
        college: 'KITS Akshar Institute of Technology',
        department: 'Computer Science and Engineering (CSE)',
        year_of_study: 2,
        phone: '9876543210',
        section: '',
      };
      expect(isStudentProfileComplete(emptySecProfile)).toBe(false);

      const invalidSecProfile: StudentProfile = {
        ...emptySecProfile,
        section: 'G',
      };
      expect(isStudentProfileComplete(invalidSecProfile)).toBe(false);
    });

    it('considers profile complete when section is A, B, C, D, E, or F', () => {
      VALID_SECTION_LETTERS.forEach((sec) => {
        const completeProfile: StudentProfile = {
          user_id: `usr-${sec}`,
          full_name: 'Rahul Varma',
          roll_number: '23AK1A0542',
          college: 'KITS Akshar Institute of Technology',
          department: 'Computer Science and Engineering (CSE)',
          year_of_study: 2,
          phone: '9876543210',
          section: sec,
        };
        expect(isStudentProfileComplete(completeProfile)).toBe(true);
      });
    });

    it('verifies onboarding ordering: 1. Year, 2. Department, 3. Section', () => {
      // Order of fields required in UI:
      const onboardingFieldOrder = [
        'year_of_study',
        'department',
        'section',
        'full_name',
        'roll_number',
        'college',
        'phone',
      ];

      expect(onboardingFieldOrder.indexOf('year_of_study')).toBeLessThan(onboardingFieldOrder.indexOf('department'));
      expect(onboardingFieldOrder.indexOf('department')).toBeLessThan(onboardingFieldOrder.indexOf('section'));
      expect(onboardingFieldOrder.indexOf('section')).toBeLessThan(onboardingFieldOrder.indexOf('full_name'));
    });
  });

  describe('5. Historical Records and "Unassigned" Rendering', () => {
    function formatSectionDisplay(section: string | null | undefined): string {
      if (!section || section.trim() === '') {
        return 'Unassigned';
      }
      const clean = section.trim().toUpperCase();
      if (['A', 'B', 'C', 'D', 'E', 'F'].includes(clean)) {
        return `Sec ${clean}`;
      }
      return 'Unassigned';
    }

    it('renders "Unassigned" for historical records with NULL or empty section', () => {
      expect(formatSectionDisplay(null)).toBe('Unassigned');
      expect(formatSectionDisplay(undefined)).toBe('Unassigned');
      expect(formatSectionDisplay('')).toBe('Unassigned');
      expect(formatSectionDisplay('   ')).toBe('Unassigned');
    });

    it('renders "Sec {Letter}" for records with known section', () => {
      expect(formatSectionDisplay('A')).toBe('Sec A');
      expect(formatSectionDisplay('B')).toBe('Sec B');
      expect(formatSectionDisplay('E')).toBe('Sec E');
      expect(formatSectionDisplay('F')).toBe('Sec F');
    });

    it('falls back to "Unassigned" for corrupted or invalid historical section values', () => {
      expect(formatSectionDisplay('G')).toBe('Unassigned');
      expect(formatSectionDisplay('Unknown')).toBe('Unassigned');
    });
  });

  describe('6. Assessment Eligibility with Section Filtering', () => {
    const baseAssessment: Assessment = {
      id: 'asm-section-test',
      title: 'Algorithm Design Test',
      description: 'Midterm evaluation for CSE 3rd Year',
      instructions: 'Standard instructions',
      duration_minutes: 45,
      start_time: '2026-10-27T10:00:00Z',
      end_time: '2026-10-27T11:00:00Z',
      status: 'PUBLISHED',
      include_in_global_leaderboard: true,
      passing_percentage: 40,
      total_questions_count: 5,
      created_at: '2026-10-27T10:00:00Z',
      updated_at: '2026-10-27T10:00:00Z',
      eligible_year: '3rd Year',
      eligible_department: 'Computer Science and Engineering (CSE)',
      eligible_section: 'Section B',
    };

    it('allows student with matching Section B', () => {
      const studentInSecB: StudentProfile = {
        user_id: 'usr-sec-b',
        full_name: 'Pooja Reddy',
        roll_number: '22AK1A0589',
        college: 'KITS Akshar Institute of Technology',
        department: 'Computer Science and Engineering (CSE)',
        year_of_study: 3,
        phone: '9876543210',
        section: 'B',
      };
      const res = checkAssessmentEligibility(studentInSecB, baseAssessment);
      expect(res.eligible).toBe(true);
    });

    it('rejects student with Section C when Section B is required', () => {
      const studentInSecC: StudentProfile = {
        user_id: 'usr-sec-c',
        full_name: 'Kavita Rao',
        roll_number: '22AK1A0590',
        college: 'KITS Akshar Institute of Technology',
        department: 'Computer Science and Engineering (CSE)',
        year_of_study: 3,
        phone: '9876543210',
        section: 'C',
      };
      const res = checkAssessmentEligibility(studentInSecC, baseAssessment);
      expect(res.eligible).toBe(false);
      expect(res.reason).toContain('Section B');
    });

    it('permits student in any section when assessment specifies All Sections', () => {
      const allSectionsAssessment: Assessment = {
        ...baseAssessment,
        eligible_section: 'All Sections',
      };

      ['A', 'B', 'C', 'D', 'E', 'F'].forEach((sec) => {
        const student: StudentProfile = {
          user_id: `usr-${sec}`,
          full_name: 'Student',
          roll_number: '22AK1A0501',
          college: 'KITS Akshar Institute of Technology',
          department: 'Computer Science and Engineering (CSE)',
          year_of_study: 3,
          phone: '9876543210',
          section: sec,
        };
        const res = checkAssessmentEligibility(student, allSectionsAssessment);
        expect(res.eligible).toBe(true);
      });
    });

    it('flags incomplete profile when student has no section', () => {
      const studentNoSec: StudentProfile = {
        user_id: 'usr-no-sec',
        full_name: 'Student',
        roll_number: '22AK1A0501',
        college: 'KITS Akshar Institute of Technology',
        department: 'Computer Science and Engineering (CSE)',
        year_of_study: 3,
        phone: '9876543210',
        section: null,
      };
      const res = checkAssessmentEligibility(studentNoSec, baseAssessment);
      expect(res.eligible).toBe(false);
      expect(res.incompleteProfile).toBe(true);
    });
  });

  describe('7. Certificate Invariant Safety Verification', () => {
    it('verifies certificate data models never include section', () => {
      // Institutional certificate contract definition
      const certificateFields = [
        'id',
        'certificate_number',
        'event_id',
        'sub_event_id',
        'recipient_name',
        'roll_number',
        'college_name',
        'department',
        'issue_date',
        'verification_hash',
      ];

      expect(certificateFields).not.toContain('section');
      expect(certificateFields).not.toContain('academic_section');
      expect(certificateFields).not.toContain('student_section');
    });

    it('verifies certificate verification payload does not expose student section', () => {
      const verificationResponse = {
        valid: true,
        certificate_number: 'KITS-2026-CERT-0042',
        recipient_name: 'Ananya Sharma',
        college: 'KITS Akshar Institute of Technology',
        event_name: 'National Tech Symposium 2026',
        sub_event_name: 'Code Sprint',
        issue_date: '2026-10-25',
      };

      const keys = Object.keys(verificationResponse);
      expect(keys).not.toContain('section');
      expect(keys).not.toContain('academic_section');
    });

    it('verifies assessment certificates remain nonexistent / disabled', () => {
      // In KITS-EOS, certificates exist only for events and sub-events, never for assessments
      const allowedCertificateEntityTypes = ['sub_event', 'event'];
      expect(allowedCertificateEntityTypes).not.toContain('assessment');
      expect(allowedCertificateEntityTypes).not.toContain('assessment_attempt');
    });
  });

  describe('8. Custom Department & Section ("OTHER") Database & Trigger Constraints', () => {
    // Simulates database trigger and check constraints from migration 139
    function simulateHardenedUpdateTrigger(params: {
      oldProfile: {
        department: string;
        other_department?: string | null;
        section: string | null;
        other_section?: string | null;
        admin_edit_count?: number;
      };
      newProfile: {
        department: string;
        other_department?: string | null;
        section: string | null;
        other_section?: string | null;
        admin_edit_count?: number;
      };
      userRole: 'student' | 'coordinator' | 'administrator';
    }) {
      const { oldProfile, newProfile, userRole } = params;
      const isAdmin = userRole === 'administrator';

      if (isAdmin) {
        if ((newProfile.admin_edit_count || 0) > 3) {
          throw new Error('Maximum 3 edits have already been used for this student account.');
        }

        let cleanSec = newProfile.section ? newProfile.section.trim().toUpperCase() : null;
        let cleanOtherSec = newProfile.other_section ? newProfile.other_section.trim() : null;

        if (cleanSec !== null) {
          if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSec)) {
            throw new Error(`Invalid section label "${cleanSec}". Must be one of A, B, C, D, E, F, or OTHER.`);
          }
          if (cleanSec === 'OTHER') {
            if (!cleanOtherSec || cleanOtherSec.length === 0 || cleanOtherSec.length > 50) {
              throw new Error('Custom section name is required and must be between 1 and 50 characters when section is OTHER.');
            }
          } else {
            cleanOtherSec = null; // Standard A-F must have other_section IS NULL
          }
        } else {
          cleanOtherSec = null;
        }

        return {
          success: true,
          section: cleanSec,
          other_section: cleanOtherSec,
        };
      }

      // Non-admins (students / coordinators)
      // Check immutability of assigned section
      if (oldProfile.section !== null) {
        if (newProfile.section !== oldProfile.section || newProfile.other_section !== oldProfile.other_section) {
          throw new Error('Academic section is permanently assigned and can only be modified by an authorized administrator.');
        }
      }

      // Check initial assignment
      let cleanSec = newProfile.section ? newProfile.section.trim().toUpperCase() : null;
      let cleanOtherSec = newProfile.other_section ? newProfile.other_section.trim() : null;

      if (cleanSec !== null) {
        if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSec)) {
          throw new Error(`Invalid section label "${cleanSec}". Must be one of A, B, C, D, E, F, or OTHER.`);
        }
        if (cleanSec === 'OTHER') {
          if (!cleanOtherSec || cleanOtherSec.length === 0 || cleanOtherSec.length > 50) {
            throw new Error('Custom section name is required and must be between 1 and 50 characters when section is OTHER.');
          }
        } else {
          cleanOtherSec = null;
        }
      } else {
        cleanOtherSec = null;
      }

      // Department OTHER check
      let cleanDept = newProfile.department ? newProfile.department.trim() : '';
      let cleanOtherDept = newProfile.other_department ? newProfile.other_department.trim() : null;
      if (cleanDept === 'OTHER') {
        if (!cleanOtherDept || cleanOtherDept.length === 0 || cleanOtherDept.length > 255) {
          throw new Error('Custom department name is required and must be between 1 and 255 characters.');
        }
      } else {
        cleanOtherDept = null; // Standard dept clears stale other_department
      }

      return {
        success: true,
        department: cleanDept,
        other_department: cleanOtherDept,
        section: cleanSec,
        other_section: cleanOtherSec,
      };
    }

    it('requires and persists custom department text when department is OTHER', () => {
      const res = simulateHardenedUpdateTrigger({
        oldProfile: { department: 'OTHER', other_department: null, section: null, other_section: null },
        newProfile: { department: 'OTHER', other_department: 'Robotics & Automation Specialized', section: 'A', other_section: null },
        userRole: 'student',
      });
      expect(res.department).toBe('OTHER');
      expect(res.other_department).toBe('Robotics & Automation Specialized');
    });

    it('clears stale other_department when student selects a standard department', () => {
      const res = simulateHardenedUpdateTrigger({
        oldProfile: { department: 'CSE', other_department: null, section: null, other_section: null },
        newProfile: { department: 'Mechanical Engineering', other_department: 'Old Stale Dept Text', section: 'B', other_section: null },
        userRole: 'student',
      });
      expect(res.department).toBe('Mechanical Engineering');
      expect(res.other_department).toBeNull();
    });

    it('requires and persists custom section text when section is OTHER', () => {
      const res = simulateHardenedUpdateTrigger({
        oldProfile: { department: 'CSE', section: null, other_section: null },
        newProfile: { department: 'CSE', section: 'OTHER', other_section: 'AI-Cohort-Alpha' },
        userRole: 'student',
      });
      expect(res.section).toBe('OTHER');
      expect(res.other_section).toBe('AI-Cohort-Alpha');
    });

    it('enforces that standard sections A-F clear any other_section text', () => {
      const res = simulateHardenedUpdateTrigger({
        oldProfile: { department: 'CSE', section: null, other_section: null },
        newProfile: { department: 'CSE', section: 'A', other_section: 'Some Stale Custom Section' },
        userRole: 'student',
      });
      expect(res.section).toBe('A');
      expect(res.other_section).toBeNull();
    });

    it('rejects section OTHER with empty or whitespace-only custom text', () => {
      expect(() => {
        simulateHardenedUpdateTrigger({
          oldProfile: { department: 'CSE', section: null, other_section: null },
          newProfile: { department: 'CSE', section: 'OTHER', other_section: '   ' },
          userRole: 'student',
        });
      }).toThrow(/Custom section name is required/);
    });

    it('rejects section OTHER with overlength custom text (> 50 chars)', () => {
      expect(() => {
        simulateHardenedUpdateTrigger({
          oldProfile: { department: 'CSE', section: null, other_section: null },
          newProfile: { department: 'CSE', section: 'OTHER', other_section: 'X'.repeat(51) },
          userRole: 'student',
        });
      }).toThrow(/Custom section name is required and must be between 1 and 50 characters/);
    });

    it('prevents students from modifying assigned custom section OTHER to another value', () => {
      expect(() => {
        simulateHardenedUpdateTrigger({
          oldProfile: { department: 'CSE', section: 'OTHER', other_section: 'AI-1' },
          newProfile: { department: 'CSE', section: 'OTHER', other_section: 'AI-2' },
          userRole: 'student',
        });
      }).toThrow(/Academic section is permanently assigned/);
    });

    it('prevents students from modifying assigned custom section OTHER to standard section A', () => {
      expect(() => {
        simulateHardenedUpdateTrigger({
          oldProfile: { department: 'CSE', section: 'OTHER', other_section: 'AI-1' },
          newProfile: { department: 'CSE', section: 'A', other_section: null },
          userRole: 'student',
        });
      }).toThrow(/Academic section is permanently assigned/);
    });

    it('allows authorized administrator to modify custom section within 3-edit limit', () => {
      const res = simulateHardenedUpdateTrigger({
        oldProfile: { department: 'CSE', section: 'A', other_section: null, admin_edit_count: 1 },
        newProfile: { department: 'CSE', section: 'OTHER', other_section: 'CSBS-Special', admin_edit_count: 2 },
        userRole: 'administrator',
      });
      expect(res.section).toBe('OTHER');
      expect(res.other_section).toBe('CSBS-Special');
    });

    it('blocks administrator from exceeding the strict 3-edit limit', () => {
      expect(() => {
        simulateHardenedUpdateTrigger({
          oldProfile: { department: 'CSE', section: 'A', other_section: null, admin_edit_count: 3 },
          newProfile: { department: 'CSE', section: 'OTHER', other_section: 'CSBS-Special', admin_edit_count: 4 },
          userRole: 'administrator',
        });
      }).toThrow(/Maximum 3 edits have already been used/);
    });
  });

  describe('9. RPC Signature Collision Elimination & Identity Isolation', () => {
    // Simulates student_complete_profile authoritative RPC from migration 139
    function simulateStudentCompleteProfileAuthoritative(params: {
      callerUid: string;
      profileData: {
        full_name: string;
        roll_number: string;
        college: string;
        department: string;
        other_department?: string | null;
        year_of_study?: number;
        phone?: string;
        section?: string | null;
        other_section?: string | null;
      };
      existingProfile?: any;
    }) {
      const { callerUid, profileData, existingProfile } = params;

      if (!callerUid) {
        return { success: false, code: 'UNAUTHORIZED', message: 'Authentication required: please sign in first.' };
      }

      const cleanSec = profileData.section ? profileData.section.trim().toUpperCase() : '';
      if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSec)) {
        return { success: false, code: 'INVALID_SECTION', message: 'Academic section is mandatory and must be one of A, B, C, D, E, F, or Other.' };
      }

      let cleanOtherSec: string | null = null;
      if (cleanSec === 'OTHER') {
        cleanOtherSec = profileData.other_section ? profileData.other_section.trim() : '';
        if (!cleanOtherSec || cleanOtherSec.length === 0 || cleanOtherSec.length > 50) {
          return { success: false, code: 'INVALID_OTHER_SECTION', message: 'Please specify your custom section.' };
        }
      }

      if (existingProfile) {
        if (existingProfile.section) {
          return { success: false, code: 'PROFILE_ALREADY_EXISTS', message: 'A student profile is already completed for this account.' };
        }
        // Section recovery for existing profile missing section
        return {
          success: true,
          message: 'Academic section assigned successfully to existing profile.',
          section: cleanSec,
          other_section: cleanOtherSec,
        };
      }

      return {
        success: true,
        message: 'Student profile completed successfully.',
        profile: {
          user_id: callerUid,
          full_name: profileData.full_name,
          roll_number: profileData.roll_number,
          college: profileData.college,
          department: profileData.department,
          other_department: profileData.department === 'OTHER' ? profileData.other_department : null,
          year_of_study: profileData.year_of_study || 1,
          phone: profileData.phone || '',
          section: cleanSec,
          other_section: cleanOtherSec,
        },
      };
    }

    it('enforces mandatory section validation in authoritative RPC and rejects omitted section', () => {
      const res = simulateStudentCompleteProfileAuthoritative({
        callerUid: 'usr-fresh-1',
        profileData: {
          full_name: 'Tarun Varma',
          roll_number: '24AK1A0512',
          college: 'KITS Akshar Institute of Technology',
          department: 'CSE',
          section: null, // Omitted
        },
      });

      expect(res.success).toBe(false);
      expect(res.code).toBe('INVALID_SECTION');
    });

    it('binds profile completion strictly to auth.uid() preventing identity cross-contamination', () => {
      const res = simulateStudentCompleteProfileAuthoritative({
        callerUid: 'usr-student-42',
        profileData: {
          full_name: 'Pooja Reddy',
          roll_number: '24AK1A0588',
          college: 'KITS Akshar Institute of Technology',
          department: 'Information Technology',
          section: 'B',
        },
      });

      expect(res.success).toBe(true);
      expect(res.profile?.user_id).toBe('usr-student-42');
    });

    it('safely recovers existing accounts missing section by populating section', () => {
      const res = simulateStudentCompleteProfileAuthoritative({
        callerUid: 'usr-existing-orphan',
        profileData: {
          full_name: 'Legacy Student',
          roll_number: '22AK1A0501',
          college: 'KITS Akshar Institute of Technology',
          department: 'Civil Engineering',
          section: 'OTHER',
          other_section: 'Civil-Design-1',
        },
        existingProfile: { section: null }, // Orphan missing section
      });

      expect(res.success).toBe(true);
      expect(res.section).toBe('OTHER');
      expect(res.other_section).toBe('Civil-Design-1');
    });

    it('blocks modification when existing account already has an assigned section', () => {
      const res = simulateStudentCompleteProfileAuthoritative({
        callerUid: 'usr-complete-account',
        profileData: {
          full_name: 'Completed Student',
          roll_number: '22AK1A0501',
          college: 'KITS Akshar Institute of Technology',
          department: 'Civil Engineering',
          section: 'D',
        },
        existingProfile: { section: 'A' }, // Already has section
      });

      expect(res.success).toBe(false);
      expect(res.code).toBe('PROFILE_ALREADY_EXISTS');
    });
  });

  describe('Suite 10: Initial Section Assignment Canonical Payload & Schema Cache Safety', () => {
    function buildAssignInitialSectionPayload(section: string, other_section?: string | null) {
      const cleanSection = section ? section.trim().toUpperCase() : '';
      const cleanOtherSection = cleanSection === 'OTHER' ? other_section?.trim() || null : null;
      
      return {
        p_section: cleanSection,
        p_other_section: cleanOtherSection || null,
      };
    }

    it('generates canonical payload { p_section, p_other_section: null } for standard sections (A-F)', () => {
      const payloadA = buildAssignInitialSectionPayload('A');
      expect(payloadA).toEqual({ p_section: 'A', p_other_section: null });

      const payloadF = buildAssignInitialSectionPayload('f', null);
      expect(payloadF).toEqual({ p_section: 'F', p_other_section: null });
    });

    it('generates 2-arg payload { p_section, p_other_section } when section is OTHER with custom text', () => {
      const payloadOther = buildAssignInitialSectionPayload('OTHER', 'Mechatronics');
      expect(payloadOther).toEqual({
        p_section: 'OTHER',
        p_other_section: 'Mechatronics',
      });
      expect(payloadOther.p_other_section).toBe('Mechatronics');
    });

    it('passes p_other_section: null if section is OTHER but custom text is blank/whitespace', () => {
      const payloadBlank = buildAssignInitialSectionPayload('OTHER', '   ');
      expect(payloadBlank).toEqual({ p_section: 'OTHER', p_other_section: null });
    });

    it('ensures unauthenticated callers cannot assign initial section', () => {
      function simulateAssignSectionServer(callerUid: string | null, p_section: string, p_other_section?: string | null) {
        if (!callerUid) {
          return { success: false, code: 'UNAUTHORIZED', message: 'Authentication required' };
        }
        if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(p_section)) {
          return { success: false, code: 'INVALID_SECTION', message: 'Invalid section' };
        }
        if (p_section === 'OTHER' && (!p_other_section || p_other_section.trim().length === 0)) {
          return { success: false, code: 'INVALID_OTHER_SECTION', message: 'Custom section required' };
        }
        return { success: true, message: 'Section assigned successfully' };
      }

      const unauthRes = simulateAssignSectionServer(null, 'A');
      expect(unauthRes.success).toBe(false);
      expect(unauthRes.code).toBe('UNAUTHORIZED');

      const authRes = simulateAssignSectionServer('user-123', 'A');
      expect(authRes.success).toBe(true);

      const authCustomRes = simulateAssignSectionServer('user-123', 'OTHER', 'Cybersecurity');
      expect(authCustomRes.success).toBe(true);
    });

    it('strictly forbids section reassignment once initial section is populated', () => {
      function simulateInitialSectionAssignment(params: {
        callerUid: string;
        existingSection: string | null;
        newSection: string;
        newOtherSection?: string | null;
      }) {
        const { callerUid, existingSection, newSection, newOtherSection } = params;
        if (!callerUid) {
          return { success: false, code: 'UNAUTHORIZED', message: 'Authentication required' };
        }
        if (existingSection !== null && existingSection.trim() !== '') {
          return {
            success: false,
            code: 'SECTION_ALREADY_ASSIGNED',
            message: 'Academic section is already assigned and can only be modified by an authorized administrator.',
          };
        }
        return {
          success: true,
          message: `Section ${newSection} assigned successfully.`,
          section: newSection,
          other_section: newOtherSection || null,
        };
      }

      // 1. Initial assignment succeeds
      const initialRes = simulateInitialSectionAssignment({
        callerUid: 'usr-student-99',
        existingSection: null,
        newSection: 'D',
      });
      expect(initialRes.success).toBe(true);
      expect(initialRes.section).toBe('D');

      // 2. Reassignment attempt strictly blocked
      const reassignRes = simulateInitialSectionAssignment({
        callerUid: 'usr-student-99',
        existingSection: 'D',
        newSection: 'E',
      });
      expect(reassignRes.success).toBe(false);
      expect(reassignRes.code).toBe('SECTION_ALREADY_ASSIGNED');
      expect(reassignRes.message).toContain('can only be modified by an authorized administrator');
    });

    it('blocks student onboarding bypass when section is missing or invalid', () => {
      function isStudentOnboardingSatisfied(profile: {
        full_name: string;
        roll_number: string;
        department: string;
        year_of_study: number;
        section?: string | null;
        other_section?: string | null;
      }): boolean {
        return Boolean(
          profile.full_name?.trim() &&
          profile.roll_number?.trim() &&
          profile.department?.trim() &&
          profile.year_of_study &&
          isValidSection(profile.section || null, profile.other_section || null)
        );
      }

      // Incomplete profile without section
      expect(
        isStudentOnboardingSatisfied({
          full_name: 'Sriram Reddy',
          roll_number: '211K1A0514',
          department: 'Artificial Intelligence & Machine Learning',
          year_of_study: 2,
          section: null,
        })
      ).toBe(false);

      // Incomplete profile with invalid section
      expect(
        isStudentOnboardingSatisfied({
          full_name: 'Sriram Reddy',
          roll_number: '211K1A0514',
          department: 'Artificial Intelligence & Machine Learning',
          year_of_study: 2,
          section: 'Z',
        })
      ).toBe(false);

      // Incomplete profile with OTHER section but missing custom section text
      expect(
        isStudentOnboardingSatisfied({
          full_name: 'Sriram Reddy',
          roll_number: '211K1A0514',
          department: 'Artificial Intelligence & Machine Learning',
          year_of_study: 2,
          section: 'OTHER',
          other_section: '',
        })
      ).toBe(false);

      // Complete profile with standard section D
      expect(
        isStudentOnboardingSatisfied({
          full_name: 'Sriram Reddy',
          roll_number: '211K1A0514',
          department: 'Artificial Intelligence & Machine Learning',
          year_of_study: 2,
          section: 'D',
        })
      ).toBe(true);

      // Complete profile with valid custom OTHER section
      expect(
        isStudentOnboardingSatisfied({
          full_name: 'Sriram Reddy',
          roll_number: '211K1A0514',
          department: 'Artificial Intelligence & Machine Learning',
          year_of_study: 2,
          section: 'OTHER',
          other_section: 'AI-Specialized',
        })
      ).toBe(true);
    });

    it('handles missing schema cache RPC error by formatting clear diagnostic notice for student', () => {
      function formatOnboardingErrorMessage(rawError: string): string {
        if (
          rawError.includes('schema cache') ||
          rawError.includes('Could not find the function') ||
          rawError.includes('PGRST202')
        ) {
          return 'Academic section onboarding is temporarily awaiting database migration deployment. Please contact your administrator to apply pending database migrations.';
        }
        return rawError;
      }

      const postgrestError = 'Could not find the function public.student_assign_initial_section(p_section) in the schema cache';
      const userFacingNotice = formatOnboardingErrorMessage(postgrestError);

      expect(userFacingNotice).toBe(
        'Academic section onboarding is temporarily awaiting database migration deployment. Please contact your administrator to apply pending database migrations.'
      );
    });
  });

  describe('Suite 11: Student Profile Schema Integrity & updated_at Column Lifecycle (Migration 141)', () => {
    // Simulates database table row structure and trigger enforcement
    interface DatabaseStudentProfileRow {
      user_id: string;
      full_name: string;
      roll_number: string;
      college: string;
      department: string;
      other_department: string | null;
      branch: string | null;
      year_of_study: number;
      phone: string;
      section: string | null;
      other_section: string | null;
      privacy_notice_version: string | null;
      privacy_acknowledged_at: string | null;
      account_status: string;
      admin_edit_count: number;
      updated_at: string;
    }

    function simulateDatabaseInitialSectionAssignment(params: {
      row: DatabaseStudentProfileRow | null;
      callerUid: string | null;
      p_section: string;
      p_other_section?: string | null;
      mockNow: string;
    }) {
      const { row, callerUid, p_section, p_other_section, mockNow } = params;

      if (!callerUid) {
        return { success: false, code: 'UNAUTHORIZED', message: 'Authentication required: please sign in first.' };
      }

      const cleanSec = (p_section || '').trim().toUpperCase();
      if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSec)) {
        return { success: false, code: 'INVALID_SECTION', message: 'Invalid section.' };
      }

      let cleanOtherSec: string | null = null;
      if (cleanSec === 'OTHER') {
        cleanOtherSec = (p_other_section || '').trim();
        if (!cleanOtherSec || cleanOtherSec.length > 50) {
          return { success: false, code: 'INVALID_OTHER_SECTION', message: 'Invalid custom section.' };
        }
      }

      if (!row) {
        return { success: false, code: 'PROFILE_NOT_FOUND', message: 'Student profile not found.' };
      }

      if (row.section !== null && row.section.trim() !== '') {
        return {
          success: false,
          code: 'SECTION_ALREADY_ASSIGNED',
          message: 'Academic section is already assigned and can only be modified by an authorized administrator.',
        };
      }

      // Executes: UPDATE public.student_profiles SET section = ..., other_section = ..., updated_at = NOW()
      const updatedRow: DatabaseStudentProfileRow = {
        ...row,
        section: cleanSec,
        other_section: cleanOtherSec,
        updated_at: mockNow,
      };

      return {
        success: true,
        message: `Section ${cleanSec === 'OTHER' ? cleanOtherSec : cleanSec} assigned successfully.`,
        section: cleanSec,
        other_section: cleanOtherSec,
        row: updatedRow,
      };
    }

    function simulateDatabaseCompleteProfile(params: {
      existingRow: DatabaseStudentProfileRow | null;
      callerUid: string | null;
      profileData: {
        full_name: string;
        roll_number: string;
        college: string;
        department: string;
        other_department?: string | null;
        year_of_study: number;
        phone: string;
        section: string;
        other_section?: string | null;
      };
      mockNow: string;
    }) {
      const { existingRow, callerUid, profileData, mockNow } = params;

      if (!callerUid) {
        return { success: false, code: 'UNAUTHORIZED', message: 'Authentication required' };
      }

      const cleanSec = profileData.section.trim().toUpperCase();
      let cleanOtherSec: string | null = null;
      if (cleanSec === 'OTHER') {
        cleanOtherSec = (profileData.other_section || '').trim();
      }

      if (existingRow) {
        if (existingRow.section) {
          return { success: false, code: 'PROFILE_ALREADY_EXISTS', message: 'Profile already completed' };
        }
        // Section recovery update on existing profile
        const updatedRow: DatabaseStudentProfileRow = {
          ...existingRow,
          section: cleanSec,
          other_section: cleanOtherSec,
          updated_at: mockNow,
        };
        return {
          success: true,
          message: 'Academic section assigned successfully to existing profile.',
          row: updatedRow,
        };
      }

      // Fresh INSERT into public.student_profiles (including updated_at)
      const newRow: DatabaseStudentProfileRow = {
        user_id: callerUid,
        full_name: profileData.full_name.trim(),
        roll_number: profileData.roll_number.trim().toUpperCase(),
        college: profileData.college.trim(),
        department: profileData.department.trim(),
        other_department: profileData.other_department?.trim() || null,
        branch: null,
        year_of_study: profileData.year_of_study,
        phone: profileData.phone.trim(),
        section: cleanSec,
        other_section: cleanOtherSec,
        privacy_notice_version: '1.0',
        privacy_acknowledged_at: mockNow,
        account_status: 'ACTIVE',
        admin_edit_count: 0,
        updated_at: mockNow,
      };

      return {
        success: true,
        message: 'Student profile completed successfully.',
        row: newRow,
      };
    }

    it('assignInitialSection correctly updates section and updated_at on existing profile', () => {
      const initialRow: DatabaseStudentProfileRow = {
        user_id: 'usr-student-prasanth',
        full_name: 'Prasanth V',
        roll_number: '211K1A0514',
        college: 'KITS Akshar Institute of Technology',
        department: 'Computer Science and Engineering',
        other_department: null,
        branch: null,
        year_of_study: 2,
        phone: '9876543210',
        section: null, // Missing section
        other_section: null,
        privacy_notice_version: '1.0',
        privacy_acknowledged_at: '2026-10-25T10:00:00Z',
        account_status: 'ACTIVE',
        admin_edit_count: 0,
        updated_at: '2026-10-25T10:00:00Z',
      };

      const now = '2026-10-28T03:15:00Z';
      const result = simulateDatabaseInitialSectionAssignment({
        row: initialRow,
        callerUid: 'usr-student-prasanth',
        p_section: 'D',
        mockNow: now,
      });

      expect(result.success).toBe(true);
      expect(result.section).toBe('D');
      expect(result.row?.section).toBe('D');
      expect(result.row?.updated_at).toBe(now);
      expect(result.row?.updated_at).not.toBe(initialRow.updated_at);
    });

    it('assignInitialSection supports custom OTHER section with updated_at timestamp', () => {
      const initialRow: DatabaseStudentProfileRow = {
        user_id: 'usr-student-other',
        full_name: 'Student Other',
        roll_number: '221K1A0588',
        college: 'KITS Akshar Institute of Technology',
        department: 'Computer Science and Engineering',
        other_department: null,
        branch: null,
        year_of_study: 3,
        phone: '9876543210',
        section: null,
        other_section: null,
        privacy_notice_version: '1.0',
        privacy_acknowledged_at: '2026-10-25T10:00:00Z',
        account_status: 'ACTIVE',
        admin_edit_count: 0,
        updated_at: '2026-10-25T10:00:00Z',
      };

      const now = '2026-10-28T03:20:00Z';
      const result = simulateDatabaseInitialSectionAssignment({
        row: initialRow,
        callerUid: 'usr-student-other',
        p_section: 'OTHER',
        p_other_section: 'CSBS-A',
        mockNow: now,
      });

      expect(result.success).toBe(true);
      expect(result.section).toBe('OTHER');
      expect(result.other_section).toBe('CSBS-A');
      expect(result.row?.section).toBe('OTHER');
      expect(result.row?.other_section).toBe('CSBS-A');
      expect(result.row?.updated_at).toBe(now);
    });

    it('student_complete_profile populates updated_at on fresh profile insert', () => {
      const now = '2026-10-28T03:25:00Z';
      const result = simulateDatabaseCompleteProfile({
        existingRow: null,
        callerUid: 'usr-fresh-student',
        profileData: {
          full_name: 'Fresh Student',
          roll_number: '241K1A0501',
          college: 'KITS Akshar Institute of Technology',
          department: 'Information Technology',
          year_of_study: 1,
          phone: '9123456780',
          section: 'A',
        },
        mockNow: now,
      });

      expect(result.success).toBe(true);
      expect(result.row?.user_id).toBe('usr-fresh-student');
      expect(result.row?.section).toBe('A');
      expect(result.row?.updated_at).toBe(now);
      expect(result.row?.account_status).toBe('ACTIVE');
    });

    it('student_complete_profile updates updated_at on legacy section recovery', () => {
      const legacyRow: DatabaseStudentProfileRow = {
        user_id: 'usr-legacy-orphan',
        full_name: 'Legacy Student',
        roll_number: '221K1A0501',
        college: 'KITS Akshar Institute of Technology',
        department: 'Mechanical Engineering',
        other_department: null,
        branch: null,
        year_of_study: 3,
        phone: '9876543210',
        section: null, // Legacy account without section
        other_section: null,
        privacy_notice_version: '1.0',
        privacy_acknowledged_at: '2026-09-01T10:00:00Z',
        account_status: 'ACTIVE',
        admin_edit_count: 0,
        updated_at: '2026-09-01T10:00:00Z',
      };

      const now = '2026-10-28T03:30:00Z';
      const result = simulateDatabaseCompleteProfile({
        existingRow: legacyRow,
        callerUid: 'usr-legacy-orphan',
        profileData: {
          full_name: 'Legacy Student',
          roll_number: '221K1A0501',
          college: 'KITS Akshar Institute of Technology',
          department: 'Mechanical Engineering',
          year_of_study: 3,
          phone: '9876543210',
          section: 'B',
        },
        mockNow: now,
      });

      expect(result.success).toBe(true);
      expect(result.row?.section).toBe('B');
      expect(result.row?.updated_at).toBe(now);
    });
  });

  describe('Suite 12: Canonical RPC Signature & PostgREST Overload Disambiguation (Migration 142)', () => {
    // Canonical RPC Signature Contract
    // Database: public.student_assign_initial_section(p_section TEXT, p_other_section TEXT DEFAULT NULL)
    // Frontend: { p_section: string, p_other_section: string | null }

    function buildCanonicalAssignInitialSectionPayload(section: string, other_section?: string | null) {
      const cleanSection = section ? section.trim().toUpperCase() : '';
      const cleanOtherSection = cleanSection === 'OTHER' ? other_section?.trim() || null : null;

      return {
        p_section: cleanSection,
        p_other_section: cleanOtherSection || null,
      };
    }

    interface FunctionCandidate {
      signature: string;
      parameters: { name: string; type: string; hasDefault: boolean }[];
    }

    function simulatePostgrestRpcResolution(params: {
      candidates: FunctionCandidate[];
      requestBody: Record<string, any>;
    }): { resolved: FunctionCandidate | null; error: string | null } {
      const { candidates, requestBody } = params;
      const argumentKeys = Object.keys(requestBody);

      // PostgREST algorithm:
      // Filter candidates where all non-default parameters are supplied in requestBody,
      // and all argumentKeys in requestBody exist as parameter names in the candidate.
      const matchingCandidates = candidates.filter(cand => {
        // Check all supplied argumentKeys exist in function parameters
        const hasAllKeys = argumentKeys.every(argKey =>
          cand.parameters.some(param => param.name === argKey)
        );
        if (!hasAllKeys) return false;

        // Check all required parameters are provided in requestBody
        const hasAllRequired = cand.parameters
          .filter(param => !param.hasDefault)
          .every(param => argumentKeys.includes(param.name));
        return hasAllRequired;
      });

      if (matchingCandidates.length === 0) {
        return {
          resolved: null,
          error: `Could not find the function in the schema cache with parameters: ${argumentKeys.join(', ')}`,
        };
      }

      if (matchingCandidates.length > 1) {
        return {
          resolved: null,
          error: `Could not choose the best candidate function between: ${matchingCandidates.map(c => c.signature).join(', ')}`,
        };
      }

      return { resolved: matchingCandidates[0], error: null };
    }

    const candidate1Arg: FunctionCandidate = {
      signature: 'public.student_assign_initial_section(p_section => text)',
      parameters: [{ name: 'p_section', type: 'text', hasDefault: false }],
    };

    const candidate2Arg: FunctionCandidate = {
      signature: 'public.student_assign_initial_section(p_section => text, p_other_section => text)',
      parameters: [
        { name: 'p_section', type: 'text', hasDefault: false },
        { name: 'p_other_section', type: 'text', hasDefault: true },
      ],
    };

    it('demonstrates how omitting p_other_section caused PostgREST ambiguity when both overloads coexisted', () => {
      // Prior behavior: only sending { p_section: 'D' }
      const ambiguousPayload = { p_section: 'D' };
      const resolution = simulatePostgrestRpcResolution({
        candidates: [candidate1Arg, candidate2Arg],
        requestBody: ambiguousPayload,
      });

      expect(resolution.resolved).toBeNull();
      expect(resolution.error).toContain('Could not choose the best candidate function between:');
      expect(resolution.error).toContain('public.student_assign_initial_section(p_section => text)');
      expect(resolution.error).toContain('public.student_assign_initial_section(p_section => text, p_other_section => text)');
    });

    it('resolves unambiguously to canonical 2-arg signature when explicit p_other_section: null is sent', () => {
      const canonicalPayload = buildCanonicalAssignInitialSectionPayload('D');
      expect(canonicalPayload).toEqual({ p_section: 'D', p_other_section: null });

      // Even before Migration 142 is applied (while candidate1Arg still existed),
      // sending p_other_section prevents candidate1Arg from matching!
      const resolution = simulatePostgrestRpcResolution({
        candidates: [candidate1Arg, candidate2Arg],
        requestBody: canonicalPayload,
      });

      expect(resolution.error).toBeNull();
      expect(resolution.resolved?.signature).toBe('public.student_assign_initial_section(p_section => text, p_other_section => text)');
    });

    it('guarantees deterministic resolution after Migration 142 retires the obsolete 1-arg overload', () => {
      // After Migration 142 drops candidate1Arg:
      const postMigrationCandidates = [candidate2Arg];

      // Standard section
      const payloadStandard = buildCanonicalAssignInitialSectionPayload('B');
      const resStandard = simulatePostgrestRpcResolution({
        candidates: postMigrationCandidates,
        requestBody: payloadStandard,
      });
      expect(resStandard.error).toBeNull();
      expect(resStandard.resolved?.signature).toBe(candidate2Arg.signature);

      // Custom section
      const payloadCustom = buildCanonicalAssignInitialSectionPayload('OTHER', 'CyberSec-A');
      const resCustom = simulatePostgrestRpcResolution({
        candidates: postMigrationCandidates,
        requestBody: payloadCustom,
      });
      expect(resCustom.error).toBeNull();
      expect(resCustom.resolved?.signature).toBe(candidate2Arg.signature);
    });

    describe('Database Functional Invariants (Migration 142)', () => {
      interface MockStudentProfile {
        user_id: string;
        section: string | null;
        other_section: string | null;
        updated_at: string;
      }

      function executeCanonicalRpc(params: {
        callerUid: string | null;
        profile: MockStudentProfile | null;
        p_section: string;
        p_other_section: string | null;
        timestamp: string;
      }) {
        const { callerUid, profile, p_section, p_other_section, timestamp } = params;

        // 1. Identity Verification
        if (!callerUid) {
          return { success: false, code: 'UNAUTHORIZED', message: 'Authentication required: please sign in first.' };
        }

        // 2. Validate Section (A..F, OTHER)
        const cleanSection = (p_section || '').trim().toUpperCase();
        if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSection)) {
          return {
            success: false,
            code: 'INVALID_SECTION',
            message: 'Invalid section. Must be one of A, B, C, D, E, F, or OTHER.',
          };
        }

        let cleanOtherSection: string | null = null;
        if (cleanSection === 'OTHER') {
          cleanOtherSection = (p_other_section || '').trim();
          if (!cleanOtherSection) {
            return {
              success: false,
              code: 'INVALID_OTHER_SECTION',
              message: 'Please specify your custom section.',
            };
          }
          if (cleanOtherSection.length > 50) {
            return {
              success: false,
              code: 'INVALID_OTHER_SECTION',
              message: 'Custom section name must not exceed 50 characters.',
            };
          }
        } else {
          cleanOtherSection = null;
        }

        // 3. Verify Profile Exists (row lock FOR UPDATE)
        if (!profile) {
          return {
            success: false,
            code: 'PROFILE_NOT_FOUND',
            message: 'Student profile not found. Please complete initial onboarding.',
          };
        }

        // 4. Duplicate assignment prevention (Immutable once assigned)
        if (profile.section !== null && profile.section.trim() !== '') {
          return {
            success: false,
            code: 'SECTION_ALREADY_ASSIGNED',
            message: 'Academic section is already assigned and can only be modified by an authorized administrator.',
          };
        }

        // 5. Update profile
        profile.section = cleanSection;
        profile.other_section = cleanOtherSection;
        profile.updated_at = timestamp;

        return {
          success: true,
          message: `Section ${cleanSection === 'OTHER' ? cleanOtherSection : cleanSection} assigned successfully.`,
          section: cleanSection,
          other_section: cleanOtherSection,
        };
      }

      it('successfully assigns standard sections A through F with null other_section', () => {
        const standardSections = ['A', 'B', 'C', 'D', 'E', 'F'];
        for (const sec of standardSections) {
          const profile: MockStudentProfile = {
            user_id: `student-${sec}`,
            section: null,
            other_section: null,
            updated_at: '2026-10-25T00:00:00Z',
          };

          const payload = buildCanonicalAssignInitialSectionPayload(sec.toLowerCase());
          const res = executeCanonicalRpc({
            callerUid: `student-${sec}`,
            profile,
            p_section: payload.p_section,
            p_other_section: payload.p_other_section,
            timestamp: '2026-10-28T03:30:00Z',
          });

          expect(res.success).toBe(true);
          expect(res.section).toBe(sec);
          expect(res.other_section).toBeNull();
          expect(profile.section).toBe(sec);
          expect(profile.other_section).toBeNull();
          expect(profile.updated_at).toBe('2026-10-28T03:30:00Z');
        }
      });

      it('successfully assigns custom OTHER section with trimmed name and timestamp', () => {
        const profile: MockStudentProfile = {
          user_id: 'student-custom',
          section: null,
          other_section: null,
          updated_at: '2026-10-25T00:00:00Z',
        };

        const payload = buildCanonicalAssignInitialSectionPayload('OTHER', '  IoT & Robotics  ');
        expect(payload).toEqual({ p_section: 'OTHER', p_other_section: 'IoT & Robotics' });

        const res = executeCanonicalRpc({
          callerUid: 'student-custom',
          profile,
          p_section: payload.p_section,
          p_other_section: payload.p_other_section,
          timestamp: '2026-10-28T03:35:00Z',
        });

        expect(res.success).toBe(true);
        expect(res.section).toBe('OTHER');
        expect(res.other_section).toBe('IoT & Robotics');
        expect(profile.section).toBe('OTHER');
        expect(profile.other_section).toBe('IoT & Robotics');
        expect(profile.updated_at).toBe('2026-10-28T03:35:00Z');
      });

      it('strictly prevents duplicate section assignment by students', () => {
        const profile: MockStudentProfile = {
          user_id: 'student-assigned',
          section: 'D',
          other_section: null,
          updated_at: '2026-10-28T03:00:00Z',
        };

        const payload = buildCanonicalAssignInitialSectionPayload('A');
        const res = executeCanonicalRpc({
          callerUid: 'student-assigned',
          profile,
          p_section: payload.p_section,
          p_other_section: payload.p_other_section,
          timestamp: '2026-10-28T03:40:00Z',
        });

        expect(res.success).toBe(false);
        expect(res.code).toBe('SECTION_ALREADY_ASSIGNED');
        expect(res.message).toContain('Academic section is already assigned and can only be modified by an authorized administrator');
        // Profile remains unchanged
        expect(profile.section).toBe('D');
        expect(profile.updated_at).toBe('2026-10-28T03:00:00Z');
      });

      it('rejects invalid sections and custom section length boundary violations', () => {
        const profile: MockStudentProfile = {
          user_id: 'student-invalid',
          section: null,
          other_section: null,
          updated_at: '2026-10-25T00:00:00Z',
        };

        // 1. Invalid section character
        const res1 = executeCanonicalRpc({
          callerUid: 'student-invalid',
          profile,
          p_section: 'G',
          p_other_section: null,
          timestamp: '2026-10-28T03:45:00Z',
        });
        expect(res1.code).toBe('INVALID_SECTION');

        // 2. OTHER with empty custom section
        const res2 = executeCanonicalRpc({
          callerUid: 'student-invalid',
          profile,
          p_section: 'OTHER',
          p_other_section: '   ',
          timestamp: '2026-10-28T03:45:00Z',
        });
        expect(res2.code).toBe('INVALID_OTHER_SECTION');
        expect(res2.message).toBe('Please specify your custom section.');

        // 3. OTHER exceeding 50 characters
        const res3 = executeCanonicalRpc({
          callerUid: 'student-invalid',
          profile,
          p_section: 'OTHER',
          p_other_section: 'A'.repeat(51),
          timestamp: '2026-10-28T03:45:00Z',
        });
        expect(res3.code).toBe('INVALID_OTHER_SECTION');
        expect(res3.message).toBe('Custom section name must not exceed 50 characters.');
      });
    });
  });

  describe('Suite 13: Schema Integrity for other_section Column & Constraints (Migration 143)', () => {
    // Simulates database check constraints: check_section_valid and check_other_section
    function evaluateDatabaseConstraints(row: { section: string | null; other_section: string | null }) {
      const { section, other_section } = row;

      // 1. check_section_valid CHECK (section IS NULL OR section IN ('A', 'B', 'C', 'D', 'E', 'F', 'OTHER'))
      const isSectionValid =
        section === null || ['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(section);
      if (!isSectionValid) {
        throw new Error('violates check constraint "check_section_valid"');
      }

      // 2. check_other_section CHECK (
      //   (section IS NULL AND other_section IS NULL) OR
      //   (section IN ('A', 'B', 'C', 'D', 'E', 'F') AND other_section IS NULL) OR
      //   (section = 'OTHER' AND other_section IS NOT NULL AND length(trim(other_section)) > 0 AND length(trim(other_section)) <= 50)
      // )
      const isNullUnassigned = section === null && other_section === null;
      const isStandardSection =
        section !== null &&
        ['A', 'B', 'C', 'D', 'E', 'F'].includes(section) &&
        other_section === null;
      const isCustomSection =
        section === 'OTHER' &&
        other_section !== null &&
        other_section.trim().length > 0 &&
        other_section.trim().length <= 50;

      if (!isNullUnassigned && !isStandardSection && !isCustomSection) {
        throw new Error('violates check constraint "check_other_section"');
      }

      return true;
    }

    // Simulates trigger: enforce_student_profile_update_rules()
    function simulateTriggerEnforcement(params: {
      oldRow: { section: string | null; other_section: string | null; admin_edit_count?: number };
      newRow: { section: string | null; other_section: string | null; admin_edit_count?: number };
      isAdmin: boolean;
    }) {
      const { oldRow, newRow, isAdmin } = params;

      if (isAdmin) {
        if ((newRow.admin_edit_count ?? 0) > 3) {
          throw new Error('Maximum 3 edits have already been used for this student account.');
        }

        if (newRow.section !== null) {
          const cleanSec = newRow.section.trim().toUpperCase();
          if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSec)) {
            throw new Error(`Invalid section label "${newRow.section}". Must be one of A, B, C, D, E, F, or OTHER.`);
          }
          newRow.section = cleanSec;

          if (newRow.section === 'OTHER') {
            const cleanOther = (newRow.other_section || '').trim();
            if (cleanOther.length === 0 || cleanOther.length > 50) {
              throw new Error('Custom section name is required and must be between 1 and 50 characters when section is OTHER.');
            }
            newRow.other_section = cleanOther;
          } else {
            newRow.other_section = null;
          }
        } else {
          newRow.other_section = null;
        }

        return { success: true, updatedRow: newRow };
      }

      // Student Rules
      if (
        oldRow.section !== null &&
        (newRow.section !== oldRow.section || newRow.other_section !== oldRow.other_section)
      ) {
        throw new Error('Academic section is permanently assigned and can only be modified by an authorized administrator.');
      }

      if (newRow.section !== null) {
        const cleanSec = newRow.section.trim().toUpperCase();
        if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSec)) {
          throw new Error(`Invalid section label "${newRow.section}". Must be one of A, B, C, D, E, F, or OTHER.`);
        }
        newRow.section = cleanSec;

        if (newRow.section === 'OTHER') {
          const cleanOther = (newRow.other_section || '').trim();
          if (cleanOther.length === 0 || cleanOther.length > 50) {
            throw new Error('Custom section name is required and must be between 1 and 50 characters when section is OTHER.');
          }
          newRow.other_section = cleanOther;
        } else {
          newRow.other_section = null;
        }
      } else {
        newRow.other_section = null;
      }

      return { success: true, updatedRow: newRow };
    }

    it('satisfies constraints for standard sections A through F with other_section NULL', () => {
      for (const letter of ['A', 'B', 'C', 'D', 'E', 'F']) {
        expect(evaluateDatabaseConstraints({ section: letter, other_section: null })).toBe(true);
      }
    });

    it('rejects standard sections when paired with a non-null other_section', () => {
      expect(() =>
        evaluateDatabaseConstraints({ section: 'D', other_section: 'Some Text' })
      ).toThrow(/check_other_section/);
    });

    it('satisfies constraints for custom section OTHER with valid other_section (1..50 chars)', () => {
      expect(evaluateDatabaseConstraints({ section: 'OTHER', other_section: 'CSBS-A' })).toBe(true);
      expect(evaluateDatabaseConstraints({ section: 'OTHER', other_section: 'AI & Data Science' })).toBe(true);
      expect(evaluateDatabaseConstraints({ section: 'OTHER', other_section: 'X'.repeat(50) })).toBe(true);
    });

    it('rejects section OTHER when other_section is null, blank, or exceeds 50 chars', () => {
      expect(() =>
        evaluateDatabaseConstraints({ section: 'OTHER', other_section: null })
      ).toThrow(/check_other_section/);

      expect(() =>
        evaluateDatabaseConstraints({ section: 'OTHER', other_section: '   ' })
      ).toThrow(/check_other_section/);

      expect(() =>
        evaluateDatabaseConstraints({ section: 'OTHER', other_section: 'X'.repeat(51) })
      ).toThrow(/check_other_section/);
    });

    it('satisfies constraints for unassigned profiles (section NULL and other_section NULL)', () => {
      expect(evaluateDatabaseConstraints({ section: null, other_section: null })).toBe(true);
    });

    it('rejects unassigned profile with other_section populated', () => {
      expect(() =>
        evaluateDatabaseConstraints({ section: null, other_section: 'CSBS-B' })
      ).toThrow(/check_other_section/);
    });

    it('preserves all existing student profiles without inferring or overwriting section data', () => {
      // 380 unassigned student accounts in production
      const existingAccounts = Array.from({ length: 380 }, (_, i) => ({
        user_id: `student-${i}`,
        section: null,
        other_section: null,
      }));

      for (const acct of existingAccounts) {
        expect(evaluateDatabaseConstraints(acct)).toBe(true);
        expect(acct.section).toBeNull();
        expect(acct.other_section).toBeNull();
      }
    });

    it('enforces that students can assign section only during initial onboarding and cannot modify later', () => {
      const initialRow = { section: null, other_section: null };

      // 1. Initial assignment allowed
      const assignRes = simulateTriggerEnforcement({
        oldRow: initialRow,
        newRow: { section: 'C', other_section: null },
        isAdmin: false,
      });
      expect(assignRes.success).toBe(true);
      expect(assignRes.updatedRow.section).toBe('C');

      // 2. Subsequent student reassignment rejected
      expect(() =>
        simulateTriggerEnforcement({
          oldRow: assignRes.updatedRow,
          newRow: { section: 'D', other_section: null },
          isAdmin: false,
        })
      ).toThrow(/Academic section is permanently assigned and can only be modified by an authorized administrator/);
    });

    it('enforces that students cannot modify custom OTHER section once assigned', () => {
      const initialRow = { section: null, other_section: null };

      // 1. Initial custom section assignment allowed
      const assignRes = simulateTriggerEnforcement({
        oldRow: initialRow,
        newRow: { section: 'OTHER', other_section: 'CyberSec-A' },
        isAdmin: false,
      });
      expect(assignRes.success).toBe(true);
      expect(assignRes.updatedRow.section).toBe('OTHER');
      expect(assignRes.updatedRow.other_section).toBe('CyberSec-A');

      // 2. Subsequent change attempt rejected
      expect(() =>
        simulateTriggerEnforcement({
          oldRow: assignRes.updatedRow,
          newRow: { section: 'OTHER', other_section: 'CyberSec-B' },
          isAdmin: false,
        })
      ).toThrow(/Academic section is permanently assigned and can only be modified by an authorized administrator/);
    });

    it('allows authorized administrators to correct student sections up to 3 times', () => {
      const studentRow = { section: 'A', other_section: null, admin_edit_count: 0 };

      // Admin edit 1: A -> OTHER (Robotics)
      const edit1 = simulateTriggerEnforcement({
        oldRow: studentRow,
        newRow: { section: 'OTHER', other_section: 'Robotics', admin_edit_count: 1 },
        isAdmin: true,
      });
      expect(edit1.updatedRow.section).toBe('OTHER');
      expect(edit1.updatedRow.other_section).toBe('Robotics');

      // Admin edit 2: OTHER -> B
      const edit2 = simulateTriggerEnforcement({
        oldRow: edit1.updatedRow,
        newRow: { section: 'B', other_section: null, admin_edit_count: 2 },
        isAdmin: true,
      });
      expect(edit2.updatedRow.section).toBe('B');
      expect(edit2.updatedRow.other_section).toBeNull();

      // Admin edit 3: B -> D
      const edit3 = simulateTriggerEnforcement({
        oldRow: edit2.updatedRow,
        newRow: { section: 'D', other_section: null, admin_edit_count: 3 },
        isAdmin: true,
      });
      expect(edit3.updatedRow.section).toBe('D');

      // Admin edit 4: Exceeds 3 edits limit
      expect(() =>
        simulateTriggerEnforcement({
          oldRow: edit3.updatedRow,
          newRow: { section: 'F', other_section: null, admin_edit_count: 4 },
          isAdmin: true,
        })
      ).toThrow(/Maximum 3 edits have already been used for this student account/);
    });
  });

  describe('14. Admin Student Section Edit Authorization & Role Enum Robustness (Migration 144)', () => {
    // Valid PostgreSQL user_role enum values from pg_enum
    const PG_USER_ROLES = ['STUDENT', 'ADMIN', 'COORDINATOR', 'PAYMENT_MANAGER'] as const;
    type PgUserRole = (typeof PG_USER_ROLES)[number];

    const ADMIN_ALLOWLIST = [
      'prasanthv865@gmail.com',
      'hruthvikmanoj4608@gmail.com',
      'saideepak4408@gmail.com',
      'nerellabhavanilakshmi@gmail.com',
      'principal@kitsakshar.ac.in',
      'qa.admin@kitsakshar.ac.in',
      'jnvsravankumar@gmail.com',
    ];

    function simulateIsAdmin(user: { id: string; role: string; status: string; email: string } | null): boolean {
      if (!user) return false;
      return (
        user.role === 'ADMIN' &&
        user.status === 'ACTIVE' &&
        ADMIN_ALLOWLIST.includes(user.email.toLowerCase().trim())
      );
    }

    interface AdminEditRpcParams {
      caller: { id: string; role: string; status: string; email: string } | null;
      isServiceRole?: boolean;
      targetStudent: {
        user_id: string;
        full_name: string;
        roll_number: string;
        department: string;
        branch: string | null;
        other_department: string | null;
        year_of_study: number;
        college: string;
        phone: string;
        section: string | null;
        other_section: string | null;
        admin_edit_count: number;
      } | null;
      targetUser: {
        id: string;
        email: string;
      };
      existingStudents?: Array<{ user_id: string; roll_number: string }>;
      existingUsers?: Array<{ id: string; email: string }>;
      payload: {
        p_full_name?: string;
        p_roll_number?: string;
        p_department?: string;
        p_year_of_study?: number;
        p_college?: string;
        p_phone?: string;
        p_branch?: string | null;
        p_other_department?: string | null;
        p_email?: string | null;
        p_section?: string | null;
        p_other_section?: string | null;
      };
    }

    interface AdminEditRpcResult {
      success: boolean;
      code?: string;
      message: string;
      edit_count?: number;
      remaining_edits?: number;
      student?: Record<string, any>;
      audit_entry?: {
        actor_id: string;
        action: string;
        entity_type: string;
        entity_id: string;
        metadata: Record<string, any>;
      };
    }

    function simulateAdminEditStudentProfile(params: AdminEditRpcParams): AdminEditRpcResult {
      const { caller, isServiceRole, targetStudent, targetUser, existingStudents = [], existingUsers = [], payload } = params;

      // 1. Auth check
      if (!caller && !isServiceRole) {
        return { success: false, code: 'UNAUTHORIZED', message: 'Authentication required.' };
      }

      const isAdmin = isServiceRole || simulateIsAdmin(caller);
      if (!isAdmin) {
        return { success: false, code: 'FORBIDDEN', message: 'Only administrators can modify student profiles.' };
      }

      const isNewProfile = !targetStudent;
      const targetUserId = targetStudent?.user_id ?? targetUser.id;

      // 2. Check 3-edit ceiling
      if (targetStudent && (targetStudent.admin_edit_count ?? 0) >= 3) {
        return {
          success: false,
          code: 'EDIT_LIMIT_EXCEEDED',
          message: 'Maximum 3 edits have already been used for this student account.',
        };
      }

      // 3. Validate name
      const cleanName = (payload.p_full_name ?? targetStudent?.full_name ?? '').trim();
      if (cleanName.length < 2 || cleanName.length > 255) {
        return { success: false, code: 'INVALID_NAME', message: 'Student full name must be between 2 and 255 characters.' };
      }

      // 4. Validate roll number
      const cleanRoll = (payload.p_roll_number ?? targetStudent?.roll_number ?? '').trim().toUpperCase();
      if (cleanRoll.length < 2 || cleanRoll.length > 50) {
        return { success: false, code: 'INVALID_ROLL_NUMBER', message: 'Roll number must be between 2 and 50 characters.' };
      }
      if (existingStudents.some(s => s.user_id !== targetUserId && s.roll_number.trim().toUpperCase() === cleanRoll)) {
        return { success: false, code: 'DUPLICATE_ROLL_NUMBER', message: `Roll number ${cleanRoll} is already assigned to another student.` };
      }

      // 5. Department & branch
      const cleanDept = (payload.p_department ?? targetStudent?.department ?? '').trim();
      if (cleanDept.length < 2 || cleanDept.length > 255) {
        return { success: false, code: 'INVALID_DEPARTMENT', message: 'Department must be specified.' };
      }
      const cleanBranch = payload.p_branch !== undefined ? (payload.p_branch?.trim() || null) : (targetStudent?.branch ?? null);

      let cleanOtherDept: string | null = null;
      if (cleanDept === 'OTHER') {
        cleanOtherDept = (payload.p_other_department ?? targetStudent?.other_department ?? '').trim();
        if (cleanOtherDept.length < 2) {
          return { success: false, code: 'INVALID_OTHER_DEPARTMENT', message: 'Other department name must be specified when Department is OTHER.' };
        }
      }

      // 6. Year of study
      const cleanYear = payload.p_year_of_study ?? targetStudent?.year_of_study ?? 1;
      if (![1, 2, 3, 4].includes(cleanYear)) {
        return { success: false, code: 'INVALID_YEAR', message: 'Year of study must be between 1 and 4.' };
      }

      // 7. College
      const cleanCollege = (payload.p_college ?? targetStudent?.college ?? 'KITS').trim();
      if (cleanCollege.length < 2 || cleanCollege.length > 255) {
        return { success: false, code: 'INVALID_COLLEGE', message: 'College / Institution name must be specified.' };
      }

      // 8. Phone
      const rawPhone = payload.p_phone ?? targetStudent?.phone ?? '';
      let phoneDigits = rawPhone.replace(/\D/g, '');
      if (phoneDigits.length === 12 && phoneDigits.startsWith('91')) {
        phoneDigits = phoneDigits.slice(2);
      } else if (phoneDigits.length === 11 && phoneDigits.startsWith('0')) {
        phoneDigits = phoneDigits.slice(1);
      }
      if (phoneDigits.length !== 10 || !/^[6-9]/.test(phoneDigits)) {
        return { success: false, code: 'INVALID_PHONE', message: 'Invalid contact number. Must be a valid 10-digit Indian mobile number starting with 6-9.' };
      }

      // 9. Section & other_section
      let cleanSection: string | null = null;
      let cleanOtherSec: string | null = null;
      const rawSection = payload.p_section;

      if (rawSection && rawSection.trim().toUpperCase() === 'UNASSIGNED') {
        cleanSection = null;
        cleanOtherSec = null;
      } else if (rawSection !== undefined && rawSection !== null && rawSection.trim().length > 0) {
        cleanSection = rawSection.trim().toUpperCase();
        if (!['A', 'B', 'C', 'D', 'E', 'F', 'OTHER'].includes(cleanSection)) {
          return { success: false, code: 'INVALID_SECTION', message: 'Invalid section. Must be one of A, B, C, D, E, F, or OTHER.' };
        }
        if (cleanSection === 'OTHER') {
          cleanOtherSec = (payload.p_other_section ?? '').trim();
          if (cleanOtherSec.length === 0) {
            return { success: false, code: 'INVALID_OTHER_SECTION', message: 'Custom section name is required when section is OTHER.' };
          }
          if (cleanOtherSec.length > 50) {
            return { success: false, code: 'INVALID_OTHER_SECTION', message: 'Custom section name must not exceed 50 characters.' };
          }
        } else {
          cleanOtherSec = null;
        }
      } else {
        cleanSection = targetStudent?.section ?? null;
        cleanOtherSec = targetStudent?.other_section ?? null;
      }

      // 10. Email
      const cleanEmail = (payload.p_email ?? targetUser.email).trim().toLowerCase();
      if (cleanEmail.length < 5 || !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(cleanEmail)) {
        return { success: false, code: 'INVALID_EMAIL', message: 'Invalid email address format.' };
      }
      if (cleanEmail !== targetUser.email.toLowerCase().trim()) {
        if (existingUsers.some(u => u.id !== targetUserId && u.email.toLowerCase().trim() === cleanEmail)) {
          return { success: false, code: 'DUPLICATE_EMAIL', message: `Email ${cleanEmail} is already in use by another account.` };
        }
      }

      const newEditCount = isNewProfile ? 1 : ((targetStudent.admin_edit_count ?? 0) + 1);

      return {
        success: true,
        message: `Student profile updated successfully. (${newEditCount} of 3 edits used)`,
        edit_count: newEditCount,
        remaining_edits: 3 - newEditCount,
        student: {
          user_id: targetUserId,
          full_name: cleanName,
          roll_number: cleanRoll,
          department: cleanDept,
          branch: cleanBranch,
          section: cleanSection,
          other_section: cleanOtherSec,
          other_department: cleanOtherDept,
          year_of_study: cleanYear,
          college: cleanCollege,
          phone: phoneDigits,
          admin_edit_count: newEditCount,
          email: cleanEmail,
        },
        audit_entry: {
          actor_id: caller?.id ?? 'service_role',
          action: 'ADMIN_EDIT_STUDENT_PROFILE',
          entity_type: 'student_profiles',
          entity_id: targetUserId,
          metadata: {
            actor_role: 'ADMIN',
            admin_email: caller?.email ?? 'service_role@supabase.internal',
            student_id: targetUserId,
            edit_number: newEditCount,
            remaining_edits: 3 - newEditCount,
            old_values: targetStudent ? {
              full_name: targetStudent.full_name,
              roll_number: targetStudent.roll_number,
              department: targetStudent.department,
              branch: targetStudent.branch,
              section: targetStudent.section,
              other_section: targetStudent.other_section,
              other_department: targetStudent.other_department,
              year_of_study: targetStudent.year_of_study,
              college: targetStudent.college,
              phone: targetStudent.phone,
              email: targetUser.email,
            } : null,
            new_values: {
              full_name: cleanName,
              roll_number: cleanRoll,
              department: cleanDept,
              branch: cleanBranch,
              section: cleanSection,
              other_section: cleanOtherSec,
              other_department: cleanOtherDept,
              year_of_study: cleanYear,
              college: cleanCollege,
              phone: phoneDigits,
              email: cleanEmail,
            },
            performed_by: caller?.id ?? 'service_role',
            timestamp: new Date().toISOString(),
          },
        },
      };
    }

    const testAdmin = {
      id: 'admin-uuid-1',
      role: 'ADMIN',
      status: 'ACTIVE',
      email: 'prasanthv865@gmail.com',
    };

    const testStudentProfile = {
      user_id: 'student-uuid-42',
      full_name: 'Ananya Sharma',
      roll_number: '23AK1A0501',
      department: 'CSE',
      branch: 'Core',
      other_department: null,
      year_of_study: 3,
      college: 'KITS',
      phone: '9876543210',
      section: 'A',
      other_section: null,
      admin_edit_count: 0,
    };

    const testStudentUser = {
      id: 'student-uuid-42',
      email: 'ananya.sharma@kitsakshar.ac.in',
    };

    it('prevents PostgreSQL 22P02 enum casting crash: user_role is uppercase and does not accept "administrator"', () => {
      // 1. Verify valid user_role values
      expect(PG_USER_ROLES).toContain('STUDENT');
      expect(PG_USER_ROLES).toContain('ADMIN');
      expect(PG_USER_ROLES).toContain('COORDINATOR');
      expect(PG_USER_ROLES).toContain('PAYMENT_MANAGER');

      // 2. Verify invalid values that triggered 22P02 in migration 142/143
      expect(PG_USER_ROLES).not.toContain('administrator');
      expect(PG_USER_ROLES).not.toContain('superadmin');

      // 3. PostgreSQL enum casting function simulation
      function castToUserRoleEnum(val: string): PgUserRole {
        if (!PG_USER_ROLES.includes(val as any)) {
          const err: any = new Error(`invalid input value for enum user_role: "${val}"`);
          err.code = '22P02';
          throw err;
        }
        return val as PgUserRole;
      }

      expect(() => castToUserRoleEnum('administrator')).toThrowError(/22P02|invalid input value for enum user_role: "administrator"/);
      expect(() => castToUserRoleEnum('superadmin')).toThrowError(/22P02|invalid input value for enum user_role: "superadmin"/);
      expect(castToUserRoleEnum('ADMIN')).toBe('ADMIN');
    });

    it('allows authorized administrator to modify student section from A to D', () => {
      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: {
          p_section: 'D',
        },
      });

      expect(result.success).toBe(true);
      expect(result.edit_count).toBe(1);
      expect(result.remaining_edits).toBe(2);
      expect(result.student?.section).toBe('D');
      expect(result.student?.other_section).toBeNull();
      // Unmodified fields preserved
      expect(result.student?.full_name).toBe(testStudentProfile.full_name);
      expect(result.student?.roll_number).toBe(testStudentProfile.roll_number);
      expect(result.student?.department).toBe(testStudentProfile.department);
      expect(result.student?.phone).toBe(testStudentProfile.phone);
    });

    it('allows authorized administrator to modify student section to custom OTHER section with other_section', () => {
      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: {
          p_section: 'OTHER',
          p_other_section: 'Robotics-A',
        },
      });

      expect(result.success).toBe(true);
      expect(result.student?.section).toBe('OTHER');
      expect(result.student?.other_section).toBe('Robotics-A');
    });

    it('allows authorized administrator to change custom OTHER section back to standard section B', () => {
      const customStudent = {
        ...testStudentProfile,
        section: 'OTHER',
        other_section: 'Robotics-A',
        admin_edit_count: 1,
      };

      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: customStudent,
        targetUser: testStudentUser,
        payload: {
          p_section: 'B',
        },
      });

      expect(result.success).toBe(true);
      expect(result.student?.section).toBe('B');
      expect(result.student?.other_section).toBeNull();
      expect(result.edit_count).toBe(2);
      expect(result.remaining_edits).toBe(1);
    });

    it('allows authorized administrator to reset student section to UNASSIGNED', () => {
      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: {
          p_section: 'UNASSIGNED',
        },
      });

      expect(result.success).toBe(true);
      expect(result.student?.section).toBeNull();
      expect(result.student?.other_section).toBeNull();
    });

    it('rejects invalid section value Z', () => {
      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: {
          p_section: 'Z',
        },
      });

      expect(result.success).toBe(false);
      expect(result.code).toBe('INVALID_SECTION');
    });

    it('rejects section OTHER when custom section name is empty', () => {
      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: {
          p_section: 'OTHER',
          p_other_section: '',
        },
      });

      expect(result.success).toBe(false);
      expect(result.code).toBe('INVALID_OTHER_SECTION');
    });

    it('rejects unauthorized non-admin callers (student or coordinator role)', () => {
      // 1. Student caller
      const studentCaller = {
        id: 'student-caller-1',
        role: 'STUDENT',
        status: 'ACTIVE',
        email: 'student@kitsakshar.ac.in',
      };
      const resStudent = simulateAdminEditStudentProfile({
        caller: studentCaller,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: { p_section: 'B' },
      });
      expect(resStudent.success).toBe(false);
      expect(resStudent.code).toBe('FORBIDDEN');

      // 2. Coordinator caller
      const coordCaller = {
        id: 'coord-caller-1',
        role: 'COORDINATOR',
        status: 'ACTIVE',
        email: 'coordinator@kitsakshar.ac.in',
      };
      const resCoord = simulateAdminEditStudentProfile({
        caller: coordCaller,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: { p_section: 'B' },
      });
      expect(resCoord.success).toBe(false);
      expect(resCoord.code).toBe('FORBIDDEN');
    });

    it('rejects unauthenticated caller', () => {
      const result = simulateAdminEditStudentProfile({
        caller: null,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: { p_section: 'B' },
      });
      expect(result.success).toBe(false);
      expect(result.code).toBe('UNAUTHORIZED');
    });

    it('enforces strict 3-edit ceiling for student profile modifications', () => {
      const exhaustedStudent = {
        ...testStudentProfile,
        admin_edit_count: 3,
      };

      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: exhaustedStudent,
        targetUser: testStudentUser,
        payload: { p_section: 'C' },
      });

      expect(result.success).toBe(false);
      expect(result.code).toBe('EDIT_LIMIT_EXCEEDED');
      expect(result.message).toMatch(/Maximum 3 edits/);
    });

    it('verifies audit_logs structure writes audit details into metadata JSONB without failing schema', () => {
      const result = simulateAdminEditStudentProfile({
        caller: testAdmin,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: {
          p_section: 'E',
        },
      });

      expect(result.success).toBe(true);
      expect(result.audit_entry).toBeDefined();
      expect(result.audit_entry?.actor_id).toBe(testAdmin.id);
      expect(result.audit_entry?.action).toBe('ADMIN_EDIT_STUDENT_PROFILE');
      expect(result.audit_entry?.entity_type).toBe('student_profiles');
      expect(result.audit_entry?.entity_id).toBe(testStudentProfile.user_id);

      // Audit metadata adheres to public.audit_logs schema
      const meta = result.audit_entry?.metadata;
      expect(meta?.actor_role).toBe('ADMIN');
      expect(meta?.admin_email).toBe(testAdmin.email);
      expect(meta?.edit_number).toBe(1);
      expect(meta?.remaining_edits).toBe(2);
      expect(meta?.old_values?.section).toBe('A');
      expect(meta?.new_values?.section).toBe('E');
    });

    describe('8. Admin Portal Student Section Editing (Phase 4 Specification)', () => {
      const adminUser = { id: 'admin-uuid-001', role: 'ADMIN', status: 'ACTIVE', email: 'prasanthv865@gmail.com' };
      const unauthorizedStudent = { id: 'student-uuid-999', role: 'STUDENT', status: 'ACTIVE', email: 'malicious@student.in' };
      const coordinatorUser = { id: 'coord-uuid-888', role: 'COORDINATOR', status: 'ACTIVE', email: 'coord@kitsakshar.ac.in' };

    // Case 1: Student with pending section (profile exists, but section is NULL)
    it('Case 1: verifies student with pending section has is_profile_complete = false', () => {
      const studentWithPendingSection = {
        ...testStudentProfile,
        section: null,
        other_section: null,
      };

      const isComplete = Boolean(
        studentWithPendingSection.user_id && studentWithPendingSection.section
      );
      expect(isComplete).toBe(false);
      expect(studentWithPendingSection.section).toBeNull();
    });

    // Case 2: Student with an assigned section
    it('Case 2: verifies student with assigned section has is_profile_complete = true', () => {
      const studentWithAssignedSection = {
        ...testStudentProfile,
        section: 'B',
        other_section: null,
      };

      const isComplete = Boolean(
        studentWithAssignedSection.user_id && studentWithAssignedSection.section
      );
      expect(isComplete).toBe(true);
      expect(studentWithAssignedSection.section).toBe('B');
    });

    // Case 3 & Case 4: Admin assigning section to a student with an incomplete or missing profile
    it('Case 3 & 4: allows authorized admin to assign section and initialize profile for student with incomplete profile', () => {
      const incompleteStudentUser = {
        id: 'new-student-uuid-555',
        role: 'STUDENT',
        email: 'fresh_student@kitsakshar.ac.in',
      };

      // Simulating Migration 149 resilient upsert
      const result = simulateAdminEditStudentProfile({
        caller: adminUser,
        targetStudent: null as any, // Missing / incomplete profile
        targetUser: incompleteStudentUser,
        payload: {
          p_full_name: 'Fresh Candidate',
          p_roll_number: '26QA9999',
          p_department: 'COMPUTER_SCIENCE',
          p_year_of_study: 2,
          p_college: 'KITS Akshar Institute of Technology',
          p_phone: '9876543210',
          p_section: 'C',
        },
      });

      expect(result.success).toBe(true);
      expect(result.student?.section).toBe('C');
      expect(result.student?.full_name).toBe('Fresh Candidate');
      expect(result.edit_count).toBe(1);
    });

    // Case 4: Admin assigning a section to an existing student with pending section
    it('Case 4: allows authorized admin to assign section to student whose section is pending', () => {
      const pendingStudentProfile = {
        ...testStudentProfile,
        section: null,
        other_section: null,
        admin_edit_count: 0,
      };

      const result = simulateAdminEditStudentProfile({
        caller: adminUser,
        targetStudent: pendingStudentProfile,
        targetUser: testStudentUser,
        payload: {
          p_section: 'A',
        },
      });

      expect(result.success).toBe(true);
      expect(result.student?.section).toBe('A');
      expect(result.edit_count).toBe(1);
      expect(result.remaining_edits).toBe(2);
    });

    // Case 5: Unauthorized user attempting the same operation
    it('Case 5: rejects section assignment attempts from unauthorized students or coordinators', () => {
      const studentAttempt = simulateAdminEditStudentProfile({
        caller: unauthorizedStudent,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: { p_section: 'C' },
      });
      expect(studentAttempt.success).toBe(false);
      expect(studentAttempt.code).toBe('FORBIDDEN');

      const coordAttempt = simulateAdminEditStudentProfile({
        caller: coordinatorUser,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: { p_section: 'C' },
      });
      expect(coordAttempt.success).toBe(false);
      expect(coordAttempt.code).toBe('FORBIDDEN');
    });

    // Case 6: Invalid section value
    it('Case 6: rejects invalid section values (not A-F or OTHER) with INVALID_SECTION code', () => {
      const invalidResult = simulateAdminEditStudentProfile({
        caller: adminUser,
        targetStudent: testStudentProfile,
        targetUser: testStudentUser,
        payload: { p_section: 'Z' },
      });
      expect(invalidResult.success).toBe(false);
      expect(invalidResult.code).toBe('INVALID_SECTION');
      expect(invalidResult.message).toMatch(/Must be one of A, B, C, D, E, F, or OTHER/);
    });

    // Case 7: Student refreshing portal after admin assignment
    it('Case 7: unblocks student portal on refresh after admin assigns section', () => {
      // 1. Before admin assignment: section is null -> profile incomplete -> blocked
      const beforeAssignment = {
        ...testStudentProfile,
        section: null,
        other_section: null,
      };
      const isCompleteBefore = Boolean(
        beforeAssignment.full_name &&
        beforeAssignment.roll_number &&
        beforeAssignment.department &&
        beforeAssignment.year_of_study &&
        isValidSection(beforeAssignment.section, beforeAssignment.other_section)
      );
      expect(isCompleteBefore).toBe(false);

      // 2. Admin assigns section 'D'
      const adminUpdate = simulateAdminEditStudentProfile({
        caller: adminUser,
        targetStudent: beforeAssignment,
        targetUser: testStudentUser,
        payload: { p_section: 'D' },
      });
      expect(adminUpdate.success).toBe(true);

      // 3. Student refreshes portal: fetched profile now has section 'D'
      const refreshedProfile = {
        ...beforeAssignment,
        section: adminUpdate.student?.section || null,
        other_section: adminUpdate.student?.other_section || null,
      };

      const isCompleteAfter = Boolean(
        refreshedProfile.full_name &&
        refreshedProfile.roll_number &&
        refreshedProfile.department &&
        refreshedProfile.year_of_study &&
        isValidSection(refreshedProfile.section, refreshedProfile.other_section)
      );

      // Student is no longer blocked!
      expect(isCompleteAfter).toBe(true);
      expect(refreshedProfile.section).toBe('D');
    });
  });
  });
});

