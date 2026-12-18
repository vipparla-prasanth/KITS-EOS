import { describe, it, expect } from 'vitest';
import {
  ALL_DEPARTMENTS_OPTION,
  ALL_SECTIONS_OPTION,
  ALL_YEARS_OPTION,
} from '@kits-eos/shared';
import {
  GUEST_DEVICE_ID_STORAGE_KEY,
  buildGuestAttemptPayload,
  deriveInitialGuestFormDefaults,
  getOrCreateGuestDeviceId,
  validateGuestPreExamInputs,
  getGuestCandidateSessionKey,
  saveGuestCandidateSession,
  getGuestCandidateSession,
  clearGuestCandidateSession,
} from './guestExamHelpers';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('Student Pre-Exam Account-Free Guest Helpers', () => {
  it('generates and persists a stable device credential in storage', () => {
    const storage = createMemoryStorage();
    const first = getOrCreateGuestDeviceId(storage);
    const second = getOrCreateGuestDeviceId(storage);

    expect(first.length).toBeGreaterThanOrEqual(8);
    expect(second).toBe(first);
    expect(storage.getItem(GUEST_DEVICE_ID_STORAGE_KEY)).toBe(first);
  });

  it('leaves defaults empty when Open Guest assessment has unrestricted cohorts', () => {
    const defaults = deriveInitialGuestFormDefaults({
      eligible_year: ALL_YEARS_OPTION,
      eligible_department: ALL_DEPARTMENTS_OPTION,
      eligible_section: ALL_SECTIONS_OPTION,
      eligible_sections: [],
    });

    expect(defaults).toEqual({
      academicYear: '',
      department: '',
      section: '',
    });
  });

  it('pre-fills only explicitly restricted single-cohort values', () => {
    const defaults = deriveInitialGuestFormDefaults({
      eligible_year: '2nd Year',
      eligible_department: 'CSE',
      eligible_section: 'Section B',
      eligible_sections: ['Section B'],
    });

    expect(defaults).toEqual({
      academicYear: '2',
      department: 'Computer Science and Engineering',
      section: 'B',
    });

    // Multiple allowed sections stay blank so participant explicitly picks one
    const multiSection = deriveInitialGuestFormDefaults({
      eligible_year: '2nd Year',
      eligible_department: 'CSE',
      eligible_sections: ['Section A', 'Section B'],
    });
    expect(multiSection.section).toBe('');
  });

  it('validates that all 5 standardized guest identity fields are populated', () => {
    const openAssessment = {
      access_mode: 'GUEST' as const,
      guest_validation_mode: 'OPEN_GUEST' as const,
      guest_required_fields: ['full_name' as const],
      eligible_year: ALL_YEARS_OPTION,
      eligible_department: ALL_DEPARTMENTS_OPTION,
      eligible_section: ALL_SECTIONS_OPTION,
    };

    const emptyRes = validateGuestPreExamInputs(openAssessment, {
      fullName: '   ',
      rollNumber: '',
      academicYear: '',
      department: '',
      section: '',
    });
    expect(emptyRes.valid).toBe(false);
    expect(emptyRes.missingFields).toEqual([
      'full_name',
      'roll_number',
      'academic_year',
      'department',
      'section',
    ]);

    const validRes = validateGuestPreExamInputs(openAssessment, {
      fullName: 'Public Contender',
      rollNumber: 'GUEST-001',
      academicYear: '2',
      department: 'Computer Science and Engineering',
      section: 'A',
    });
    expect(validRes.valid).toBe(true);

    const payload = buildGuestAttemptPayload({
      assessmentId: 'asm-open-1',
      assessment: openAssessment,
      values: {
        fullName: ' Public Contender ',
        rollNumber: ' guest-001 ',
        academicYear: '2',
        department: 'Computer Science and Engineering',
        section: 'A',
      },
      deviceId: 'device-cred-1234',
    });

    expect(payload).toEqual({
      assessmentId: 'asm-open-1',
      fullName: 'PUBLIC CONTENDER',
      rollNumber: 'GUEST-001',
      academicYear: '2',
      department: 'COMPUTER SCIENCE AND ENGINEERING',
      section: 'A',
      sessionToken: null,
      deviceId: 'device-cred-1234',
      accessKey: null,
    });
  });

  it('requires all five institutional fields in ROSTER_VALIDATED mode', () => {
    const rosterAssessment = {
      access_mode: 'GUEST' as const,
      guest_validation_mode: 'ROSTER_VALIDATED' as const,
      guest_required_fields: ['full_name' as const],
      eligible_year: ALL_YEARS_OPTION,
      eligible_department: ALL_DEPARTMENTS_OPTION,
      eligible_section: ALL_SECTIONS_OPTION,
    };

    const partial = validateGuestPreExamInputs(rosterAssessment, {
      fullName: 'Student Name',
      rollNumber: '22KD1A0501',
      academicYear: '',
      department: 'CSE',
      section: '',
    });
    expect(partial.valid).toBe(false);
    expect(partial.missingFields).toEqual(['academic_year', 'section']);
  });

  describe('Multi-Candidate Session Isolation & Storage', () => {
    it('isolates guest storage keys by candidate roll number', () => {
      expect(getGuestCandidateSessionKey('asm-101', '25JK1A42J1')).toBe(
        'kits_eos_guest_session_asm-101_25JK1A42J1'
      );
      expect(getGuestCandidateSessionKey('asm-101', '25jk1a42k9')).toBe(
        'kits_eos_guest_session_asm-101_25JK1A42K9'
      );
      expect(getGuestCandidateSessionKey('asm-101')).toBe(
        'kits_eos_guest_session_asm-101'
      );
    });

    it('saves and retrieves tokens independently for Candidate A and Candidate B on same device', () => {
      saveGuestCandidateSession('asm-202', '25JK1A42J1', 'token-james');
      saveGuestCandidateSession('asm-202', '25JK1A42K9', 'token-sarah');

      expect(getGuestCandidateSession('asm-202', '25JK1A42J1')).toBe('token-james');
      expect(getGuestCandidateSession('asm-202', '25JK1A42K9')).toBe('token-sarah');
    });

    it('clears active candidate session without mutating another candidate records', () => {
      saveGuestCandidateSession('asm-303', '25JK1A42J1', 'token-james');
      saveGuestCandidateSession('asm-303', '25JK1A42K9', 'token-sarah');

      clearGuestCandidateSession('asm-303', '25JK1A42K9');

      expect(getGuestCandidateSession('asm-303', '25JK1A42K9')).toBeNull();
      // Candidate A session remains intact
      expect(getGuestCandidateSession('asm-303', '25JK1A42J1')).toBe('token-james');
    });

    it('prevents sending Candidate A session token when Candidate B with different roll number submits', () => {
      const payloadCandidateB = buildGuestAttemptPayload({
        assessmentId: 'asm-404',
        assessment: {
          access_mode: 'GUEST',
          guest_validation_mode: 'OPEN_GUEST',
          guest_required_fields: ['full_name', 'roll_number'],
        },
        values: {
          fullName: 'Candidate B',
          rollNumber: '25JK1A42K9',
          academicYear: '2',
          department: 'CSE',
          section: 'A',
        },
        existingSessionToken: 'token-james',
        candidateRollForExistingToken: '25JK1A42J1',
      });

      // Session token must be null because roll numbers differ!
      expect(payloadCandidateB.sessionToken).toBeNull();
      expect(payloadCandidateB.rollNumber).toBe('25JK1A42K9');
    });
  });

  describe('Assessment Department Restriction Validation & Canonical Mapping', () => {
    const baseOpenAssessment = {
      access_mode: 'GUEST' as const,
      guest_validation_mode: 'OPEN_GUEST' as const,
      guest_required_fields: ['full_name' as const, 'roll_number' as const, 'department' as const],
      eligible_year: ALL_YEARS_OPTION,
      eligible_department: ALL_DEPARTMENTS_OPTION,
      eligible_section: ALL_SECTIONS_OPTION,
    };

    it('accepts all five allowed assessment departments and rejects unsupported ones', () => {
      const allowed = [
        'Information Technology',
        'Data Science',
        'Artificial Intelligence and Machine Learning',
        'Electronics and Communication Engineering',
        'Computer Science Engineering',
      ];

      for (const dept of allowed) {
        const res = validateGuestPreExamInputs(baseOpenAssessment, {
          fullName: 'Test Student',
          rollNumber: '22KD1A0501',
          academicYear: '2',
          department: dept,
          section: 'A',
        });
        expect(res.valid).toBe(true);
      }

      for (const blocked of ['Mechanical Engineering', 'Civil Engineering', 'Electrical and Electronics Engineering', 'OTHER']) {
        const res = validateGuestPreExamInputs(baseOpenAssessment, {
          fullName: 'Test Student',
          rollNumber: '22KD1A0501',
          academicYear: '2',
          department: blocked,
          section: 'A',
        });
        expect(res.valid).toBe(false);
        expect(res.missingFields).toEqual(['department']);
      }
    });

    it('maps displayed assessment department labels to canonical DB values in payload', () => {
      const payloadCse = buildGuestAttemptPayload({
        assessmentId: 'asm-dept-1',
        assessment: baseOpenAssessment,
        values: {
          fullName: 'Student One',
          rollNumber: '22KD1A0501',
          academicYear: '',
          department: 'Computer Science Engineering',
          section: '',
        },
        deviceId: 'dev-1',
      });
      expect(payloadCse.department).toBe('COMPUTER SCIENCE AND ENGINEERING');

      const payloadAiml = buildGuestAttemptPayload({
        assessmentId: 'asm-dept-1',
        assessment: baseOpenAssessment,
        values: {
          fullName: 'Student Two',
          rollNumber: '22KD1A4201',
          academicYear: '',
          department: 'Artificial Intelligence and Machine Learning',
          section: '',
        },
        deviceId: 'dev-2',
      });
      expect(payloadAiml.department).toBe('ARTIFICIAL INTELLIGENCE & MACHINE LEARNING');
    });
  });
});

