import {
  ALL_DEPARTMENTS_OPTION,
  ALL_SECTIONS_OPTION,
  VALID_SECTION_LETTERS,
  isAllowedAssessmentDepartment,
  mapAssessmentDepartmentToCanonical,
  normalizeGuestValidationMode,
  normalizeSectionLetter,
  resolveEffectiveGuestFields,
  type Assessment,
  type GuestIdentityField,
} from '@kits-eos/shared';

export const GUEST_DEVICE_ID_STORAGE_KEY = 'kits_eos_guest_device_id';
export const GUEST_SECTION_OPTIONS = [...VALID_SECTION_LETTERS, 'OTHER'] as const;
export const GUEST_YEAR_OPTIONS = ['1', '2', '3', '4'] as const;

export interface GuestPreExamFormValues {
  fullName: string;
  rollNumber: string;
  academicYear: string;
  department: string;
  section: string;
  recoveryToken?: string;
}

const memoryStorage = new Map<string, string>();
const defaultStorageFallback = {
  getItem: (k: string) => memoryStorage.get(k) ?? null,
  setItem: (k: string, v: string) => { memoryStorage.set(k, v); },
  removeItem: (k: string) => { memoryStorage.delete(k); },
};

function resolveStorage(custom?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null) {
  if (custom !== undefined && custom !== null) return custom;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) return (globalThis as any).localStorage;
  return defaultStorageFallback;
}

/**
 * Returns a candidate-isolated localStorage key for guest session tokens.
 */
export function getGuestCandidateSessionKey(assessmentId: string, rollNumber?: string | null): string {
  const cleanRoll = String(rollNumber || '').trim().toUpperCase();
  if (cleanRoll) {
    return `kits_eos_guest_session_${assessmentId}_${cleanRoll}`;
  }
  return `kits_eos_guest_session_${assessmentId}`;
}

/**
 * Saves guest candidate session token isolated by candidate institutional roll number,
 * preserving existing attempt pointers without stomping other candidates on shared devices.
 */
export function saveGuestCandidateSession(
  assessmentId: string,
  rollNumber: string | null | undefined,
  sessionToken: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): void {
  const store = resolveStorage(storage);
  const cleanRoll = String(rollNumber || '').trim().toUpperCase();
  if (cleanRoll) {
    const rollKey = getGuestCandidateSessionKey(assessmentId, cleanRoll);
    store.setItem(rollKey, sessionToken);
    store.setItem(`kits_eos_guest_active_roll_${assessmentId}`, cleanRoll);
  }
  store.setItem(`kits_eos_guest_last_token_${assessmentId}`, sessionToken);
  store.setItem(`kits_eos_guest_session_${assessmentId}`, sessionToken);
}

/**
 * Retrieves candidate-isolated session token for the specified candidate roll number.
 */
export function getGuestCandidateSession(
  assessmentId: string,
  rollNumber?: string | null,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): string | null {
  const store = resolveStorage(storage);
  const cleanRoll = String(rollNumber || '').trim().toUpperCase();
  if (cleanRoll) {
    const rollKey = getGuestCandidateSessionKey(assessmentId, cleanRoll);
    const token = store.getItem(rollKey);
    if (token) return token;
  }
  const activeRoll = store.getItem(`kits_eos_guest_active_roll_${assessmentId}`);
  if (activeRoll) {
    const rollKey = getGuestCandidateSessionKey(assessmentId, activeRoll);
    const token = store.getItem(rollKey);
    if (token) return token;
  }
  const lastToken = store.getItem(`kits_eos_guest_last_token_${assessmentId}`);
  if (lastToken) return lastToken;
  return store.getItem(`kits_eos_guest_session_${assessmentId}`);
}

/**
 * Returns the currently active guest roll number on this device, if any.
 */
export function getGuestActiveRollNumber(
  assessmentId: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): string | null {
  const store = resolveStorage(storage);
  return store.getItem(`kits_eos_guest_active_roll_${assessmentId}`) || null;
}

/**
 * Clears local session state for the active or specified candidate on this device.
 * Never touches or mutates candidate attempts in Supabase database.
 */
export function clearGuestCandidateSession(
  assessmentId: string,
  rollNumber?: string | null,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): void {
  const store = resolveStorage(storage);
  const cleanRoll = String(rollNumber || '').trim().toUpperCase();
  if (cleanRoll) {
    store.removeItem(getGuestCandidateSessionKey(assessmentId, cleanRoll));
  }
  const activeRoll = store.getItem(`kits_eos_guest_active_roll_${assessmentId}`);
  if (activeRoll) {
    store.removeItem(getGuestCandidateSessionKey(assessmentId, activeRoll));
    store.removeItem(`kits_eos_guest_active_roll_${assessmentId}`);
  }
  store.removeItem(`kits_eos_guest_last_token_${assessmentId}`);
  store.removeItem(`kits_eos_guest_session_${assessmentId}`);
}

/**
 * Returns or creates a persistent per-browser device identifier in localStorage
 * for duplicate-attempt detection on Open Guest assessments without roll numbers.
 */
export function getOrCreateGuestDeviceId(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): string {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;

  const generateId = (): string => {
    if (typeof crypto !== 'undefined') {
      if (typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
      if (typeof crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    }
    return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  };

  if (!targetStorage) {
    return generateId();
  }

  try {
    const existing = targetStorage.getItem(GUEST_DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const created = generateId();
    targetStorage.setItem(GUEST_DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateId();
  }
}

/**
 * Derives sensible non-polluting initial defaults for guest form fields based
 * only on explicitly restricted assessment cohort settings.
 */
export function deriveInitialGuestFormDefaults(
  assessment?: Partial<Assessment> | null
): Pick<GuestPreExamFormValues, 'academicYear' | 'department' | 'section'> {
  let academicYear = '';
  const rawYear = String(assessment?.eligible_year || '').trim();
  const upperYear = rawYear.toUpperCase();
  if (rawYear && upperYear !== 'ALL' && upperYear !== 'ALL YEARS') {
    const digits = rawYear.replace(/\D/g, '');
    if ((GUEST_YEAR_OPTIONS as readonly string[]).includes(digits)) {
      academicYear = digits;
    }
  }

  let department = '';
  const rawDept = String(assessment?.eligible_department || '').trim();
  if (rawDept && rawDept !== ALL_DEPARTMENTS_OPTION && rawDept.toUpperCase() !== 'ALL') {
    const canonicalDept = mapAssessmentDepartmentToCanonical(rawDept);
    if (canonicalDept) {
      department = canonicalDept;
    }
  }

  let section = '';
  const explicitSections =
    Array.isArray(assessment?.eligible_sections) && assessment.eligible_sections.length > 0
      ? assessment.eligible_sections
      : assessment?.eligible_section
        ? assessment.eligible_section.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
  const restrictedSections = explicitSections.filter(
    (s) => s !== ALL_SECTIONS_OPTION && s.toUpperCase() !== 'ALL'
  );
  if (restrictedSections.length === 1) {
    const normSec = normalizeSectionLetter(restrictedSections[0]);
    if (normSec && (GUEST_SECTION_OPTIONS as readonly string[]).includes(normSec)) {
      section = normSec;
    }
  }

  return { academicYear, department, section };
}

const FIELD_LABELS: Record<GuestIdentityField, string> = {
  full_name: 'Full Name',
  roll_number: 'Roll Number / ID',
  academic_year: 'Academic Year',
  department: 'Department',
  section: 'Section',
};

/**
 * Validates that every dynamically required guest identity field is populated.
 */
export function validateGuestPreExamInputs(
  assessment: Partial<Assessment> | null | undefined,
  values: GuestPreExamFormValues
): { valid: boolean; missingFields: GuestIdentityField[]; message: string | null } {
  const mode = normalizeGuestValidationMode(assessment?.guest_validation_mode);
  const recoveryCode = String(values.recoveryToken || '').trim();

  // Recovery code alone can resume an active OPEN_GUEST session across devices
  if (mode === 'OPEN_GUEST' && recoveryCode.length > 0) {
    return { valid: true, missingFields: [], message: null };
  }

  const requiredFields = resolveEffectiveGuestFields(assessment);
  const missingFields: GuestIdentityField[] = [];

  for (const field of requiredFields) {
    if (field === 'full_name' && !values.fullName.trim()) {
      missingFields.push(field);
    } else if (field === 'roll_number' && !values.rollNumber.trim()) {
      missingFields.push(field);
    } else if (field === 'academic_year' && !values.academicYear.trim()) {
      missingFields.push(field);
    } else if (field === 'department' && (!values.department.trim() || !isAllowedAssessmentDepartment(values.department))) {
      missingFields.push(field);
    } else if (field === 'section' && !values.section.trim()) {
      missingFields.push(field);
    }
  }

  if (missingFields.length === 0) {
    return { valid: true, missingFields: [], message: null };
  }

  const readable = missingFields.map((f) => FIELD_LABELS[f]).join(', ');
  return {
    valid: false,
    missingFields,
    message: `Please provide the required participant details: ${readable}.`,
  };
}

/**
 * Builds the guest RPC payload including ONLY fields required by the active
 * validation mode and cohort filters so uncollected fields remain clean NULLs.
 */
export function buildGuestAttemptPayload(params: {
  assessmentId: string;
  assessment: Partial<Assessment> | null | undefined;
  values: GuestPreExamFormValues;
  existingSessionToken?: string | null;
  candidateRollForExistingToken?: string | null;
  deviceId?: string | null;
  accessKey?: string | null;
}) {
  const requiredFields = new Set(resolveEffectiveGuestFields(params.assessment));
  const cleanRoll = params.values.rollNumber.trim().toUpperCase();
  const cleanName = params.values.fullName.trim().toUpperCase();
  const cleanYear = params.values.academicYear.trim().toUpperCase();
  const canonicalDept = mapAssessmentDepartmentToCanonical(params.values.department);
  const cleanDept = (canonicalDept || params.values.department.trim()).toUpperCase();
  const cleanSec = params.values.section.trim().toUpperCase();
  const recovery = String(params.values.recoveryToken || '').trim().toUpperCase();

  // Strictly prevent sending Candidate A's session token if Candidate B enters a different roll number
  const candidateToken =
    params.candidateRollForExistingToken &&
    cleanRoll &&
    params.candidateRollForExistingToken !== cleanRoll
      ? null
      : params.existingSessionToken || null;

  return {
    assessmentId: params.assessmentId,
    fullName: requiredFields.has('full_name') && cleanName ? cleanName : null,
    rollNumber: requiredFields.has('roll_number') && cleanRoll ? cleanRoll : null,
    academicYear: requiredFields.has('academic_year') && cleanYear ? cleanYear : null,
    department: requiredFields.has('department') && cleanDept ? cleanDept : null,
    section: requiredFields.has('section') && cleanSec ? cleanSec : null,
    sessionToken: recovery || candidateToken || null,
    deviceId: params.deviceId || getOrCreateGuestDeviceId(),
    accessKey: params.accessKey?.trim() || null,
  };
}

