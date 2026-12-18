import type { SubEvent } from '../types/models';

export interface StructuredParticipantInput {
  name: string;
  roll_number: string;
  department: string;
  year_of_study: number | string;
  section: string;
  email: string;
  phone: string;
  college: string;
  is_leader?: boolean;
}

export interface ParticipantValidationResult {
  valid: boolean;
  error?: string;
  code?: string;
}

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export const HOME_INSTITUTION_CANONICAL_NAMES = new Set([
  'KITS AKSHAR INSTITUTE OF TECHNOLOGY',
  'KITS',
  'KKR & KSR INSTITUTE OF TECHNOLOGY AND SCIENCES',
  'KKR AND KSR INSTITUTE OF TECHNOLOGY AND SCIENCES',
]);

export function normalizeParticipantRoll(roll: unknown): string {
  return String(roll ?? '').trim().replace(/\s+/g, '').toUpperCase();
}

export function normalizeParticipantCollege(college: unknown): string {
  return String(college ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function normalizeParticipantEmail(email: unknown): string {
  return String(email ?? '').trim().toLowerCase();
}

export function normalizeParticipantPhoneDigits(phone: unknown): string {
  return String(phone ?? '').trim().replace(/[^0-9]/g, '');
}

export function getParticipantIdentityKey(college: unknown, rollNumber: unknown): string {
  return `${normalizeParticipantCollege(college)}::${normalizeParticipantRoll(rollNumber)}`;
}

export function isValidParticipantEmail(email: unknown): boolean {
  const normalized = normalizeParticipantEmail(email);
  return EMAIL_REGEX.test(normalized);
}

export function isValidParticipantPhone(phone: unknown): boolean {
  const digits = normalizeParticipantPhoneDigits(phone);
  return digits.length >= 10 && digits.length <= 15;
}

export function getEffectiveTeamSizeBounds(subEvent?: Pick<SubEvent, 'participation_type' | 'min_team_size' | 'max_team_size'> | null): {
  minTeamSize: number;
  maxTeamSize: number;
} {
  if (!subEvent || subEvent.participation_type === 'SOLO') {
    return { minTeamSize: 1, maxTeamSize: 1 };
  }
  const maxTeamSize = Math.max(2, Number(subEvent.max_team_size || 4));
  const rawMin = subEvent.min_team_size !== undefined && subEvent.min_team_size !== null
    ? Number(subEvent.min_team_size)
    : 2;
  const minTeamSize = Math.min(maxTeamSize, Math.max(2, rawMin));
  return { minTeamSize, maxTeamSize };
}

export function validateParticipantRecord(
  member: Partial<StructuredParticipantInput>,
  label = 'Participant'
): ParticipantValidationResult {
  const fullName = String(member.name ?? '').trim();
  const roll = String(member.roll_number ?? '').trim();
  const dept = String(member.department ?? '').trim();
  const year = Number(member.year_of_study);
  const section = String(member.section ?? '').trim();
  const email = normalizeParticipantEmail(member.email);
  const phone = String(member.phone ?? '').trim();
  const college = String(member.college ?? '').trim();

  if (fullName.length < 2) {
    return { valid: false, code: 'INVALID_NAME', error: `${label}: Full Name is required (minimum 2 characters).` };
  }
  if (!roll) {
    return { valid: false, code: 'INVALID_ROLL', error: `${label}: Roll Number / Hall Ticket Number is required.` };
  }
  if (!dept) {
    return { valid: false, code: 'INVALID_DEPARTMENT', error: `${label}: Department / Branch is required.` };
  }
  if (!Number.isInteger(year) || year < 1 || year > 6) {
    return { valid: false, code: 'INVALID_YEAR', error: `${label}: Year of Study must be between 1 and 6.` };
  }
  if (!section) {
    return { valid: false, code: 'INVALID_SECTION', error: `${label}: Section is required.` };
  }
  if (!isValidParticipantEmail(email)) {
    return { valid: false, code: 'INVALID_EMAIL', error: `${label}: Valid Email Address is required.` };
  }
  if (!isValidParticipantPhone(phone)) {
    return { valid: false, code: 'INVALID_PHONE', error: `${label}: Valid 10-digit Mobile Number is required.` };
  }
  if (college.length < 2) {
    return { valid: false, code: 'INVALID_COLLEGE', error: `${label}: College / Institution is required.` };
  }

  return { valid: true };
}

export function validateCollegeEligibility(
  college: string,
  subEvent?: Pick<SubEvent, 'college_restriction_mode' | 'allowed_colleges'> | null
): boolean {
  const mode = subEvent?.college_restriction_mode ?? 'OPEN';
  const normCollege = normalizeParticipantCollege(college);
  if (!normCollege) return false;

  if (mode === 'HOME_ONLY') {
    return HOME_INSTITUTION_CANONICAL_NAMES.has(normCollege);
  }
  if (mode === 'CUSTOM' && Array.isArray(subEvent?.allowed_colleges) && subEvent.allowed_colleges.length > 0) {
    const allowedSet = new Set(subEvent.allowed_colleges.map((c) => normalizeParticipantCollege(c)).filter(Boolean));
    return allowedSet.size === 0 || allowedSet.has(normCollege);
  }
  return true;
}

export function validateTeamSubmission(params: {
  mode: 'SOLO' | 'TEAM';
  teamName?: string;
  subEvent?: Pick<SubEvent, 'participation_type' | 'min_team_size' | 'max_team_size' | 'college_restriction_mode' | 'allowed_colleges'> | null;
  members: Partial<StructuredParticipantInput>[];
}): ParticipantValidationResult {
  const { mode, teamName, subEvent, members } = params;

  if (!Array.isArray(members) || members.length === 0) {
    return { valid: false, code: 'VALIDATION_ERROR', error: 'At least one participant is required.' };
  }

  if (mode === 'TEAM') {
    if (!teamName || !teamName.trim()) {
      return { valid: false, code: 'INVALID_TEAM_NAME', error: 'Team Name is required for team registration.' };
    }
    const { minTeamSize, maxTeamSize } = getEffectiveTeamSizeBounds(subEvent);
    if (members.length < minTeamSize) {
      return {
        valid: false,
        code: 'TEAM_TOO_SMALL',
        error: `This sub-event requires at least ${minTeamSize} team members (including the team leader).`,
      };
    }
    if (members.length > maxTeamSize) {
      return {
        valid: false,
        code: 'TEAM_TOO_LARGE',
        error: `Team size cannot exceed ${maxTeamSize} members for this sub-event.`,
      };
    }
  } else if (members.length !== 1) {
    return { valid: false, code: 'VALIDATION_ERROR', error: 'Solo registration must have exactly 1 participant.' };
  }

  const seenIdentityKeys = new Set<string>();
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const label = mode === 'SOLO' ? 'Participant' : (i === 0 ? 'Team Leader' : `Member ${i + 1}`);
    const fieldCheck = validateParticipantRecord(m, label);
    if (!fieldCheck.valid) return fieldCheck;

    if (!validateCollegeEligibility(String(m.college ?? ''), subEvent)) {
      return {
        valid: false,
        code: 'COLLEGE_NOT_ELIGIBLE',
        error: `${label} (${m.college}) does not meet the college eligibility restriction configured for this sub-event.`,
      };
    }

    const identityKey = getParticipantIdentityKey(m.college, m.roll_number);
    if (seenIdentityKeys.has(identityKey)) {
      return {
        valid: false,
        code: 'DUPLICATE_TEAMMATE_ROLL',
        error: `Duplicate participant detected (${String(m.roll_number).trim().toUpperCase()} - ${String(m.college).trim()}). Each member in a team must be distinct.`,
      };
    }
    seenIdentityKeys.add(identityKey);
  }

  return { valid: true };
}
