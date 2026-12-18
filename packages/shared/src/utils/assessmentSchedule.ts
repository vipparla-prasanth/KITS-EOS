import type { Assessment } from '../types/models';
import {
  normalizeGuestRequiredFields,
  normalizeGuestValidationMode,
} from '../constants/academic';

export type AssessmentDetailsUpdatePayload = Omit<
  Partial<Assessment>,
  'id' | 'start_time' | 'end_time' | 'status' | 'created_at' | 'updated_at'
>;

export interface AssessmentScheduleUpdatePayload {
  start_time?: string;
  end_time?: string;
}

export interface AssessmentScheduleDiffResult {
  changed: boolean;
  startChanged: boolean;
  endChanged: boolean;
  patch: AssessmentScheduleUpdatePayload;
}

export interface AssessmentDetailsDiffResult {
  changed: boolean;
  patch: AssessmentDetailsUpdatePayload;
  sectionsDiffer: boolean;
  eligibilityChanged: boolean;
}

const ALLOWED_DETAIL_KEYS = new Set<keyof AssessmentDetailsUpdatePayload>([
  'title',
  'description',
  'instructions',
  'duration_minutes',
  'passing_percentage',
  'total_questions_count',
  'include_in_global_leaderboard',
  'randomize_questions',
  'randomize_options',
  'speed_bonus_config',
  'access_mode',
  'guest_validation_mode',
  'guest_required_fields',
  'eligible_year',
  'eligible_department',
  'eligible_section',
  'eligible_sections',
  'conducted_by',
  'event_id',
  'sub_event_id',
]);

/**
 * Compares two ISO-8601 timestamp strings by exact string equality or exact
 * parsed epoch milliseconds so equivalent UTC/offset representations match
 * without introducing timezone drift.
 */
export function areScheduleInstantsEqual(
  a?: string | null,
  b?: string | null
): boolean {
  const normA = typeof a === 'string' ? a.trim() : '';
  const normB = typeof b === 'string' ? b.trim() : '';

  if (!normA && !normB) return true;
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const msA = Date.parse(normA);
  const msB = Date.parse(normB);
  return Number.isFinite(msA) && Number.isFinite(msB) && msA === msB;
}

/**
 * Removes start_time, end_time, and non-editable lifecycle fields so detail
 * updates can never overwrite an assessment's schedule.
 */
export function stripScheduleFields<T extends Record<string, any>>(
  payload: T
): AssessmentDetailsUpdatePayload {
  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(payload || {})) {
    if (key === 'start_time' || key === 'end_time') continue;
    if (!ALLOWED_DETAIL_KEYS.has(key as keyof AssessmentDetailsUpdatePayload)) continue;
    if (value !== undefined) {
      sanitized[key] = value;
    }
  }
  return sanitized as AssessmentDetailsUpdatePayload;
}

/**
 * Computes a narrowly scoped patch containing only the schedule timestamp(s)
 * that actually changed compared to the persisted assessment record.
 */
export function buildAssessmentScheduleDiff(
  nextStart?: string | null,
  nextEnd?: string | null,
  existingStart?: string | null,
  existingEnd?: string | null
): AssessmentScheduleDiffResult {
  const startChanged = !areScheduleInstantsEqual(nextStart, existingStart);
  const endChanged = !areScheduleInstantsEqual(nextEnd, existingEnd);

  const patch: AssessmentScheduleUpdatePayload = {};
  if (startChanged && nextStart) {
    patch.start_time = new Date(nextStart).toISOString();
  }
  if (endChanged && nextEnd) {
    patch.end_time = new Date(nextEnd).toISOString();
  }

  return {
    changed: startChanged || endChanged,
    startChanged,
    endChanged,
    patch,
  };
}

function areStringArraysEqual(
  a?: readonly string[] | null,
  b?: readonly string[] | null
): boolean {
  const arrA = Array.isArray(a) ? a : [];
  const arrB = Array.isArray(b) ? b : [];
  if (arrA.length !== arrB.length) return false;
  return arrA.every((item, idx) => item === arrB[idx]);
}

/**
 * Computes a narrowly scoped non-schedule patch containing only assessment
 * settings/detail fields that differ from the existing persisted record.
 */
export function buildAssessmentDetailsDiff(
  next: AssessmentDetailsUpdatePayload,
  existing: Partial<Assessment>
): AssessmentDetailsDiffResult {
  const patch: AssessmentDetailsUpdatePayload = {};

  if (next.title !== undefined) {
    const cleanTitle = next.title.trim();
    if (cleanTitle !== (existing.title || '').trim()) {
      patch.title = cleanTitle;
    }
  }

  if (next.description !== undefined) {
    const cleanDesc = next.description.trim();
    if (cleanDesc !== (existing.description || '').trim()) {
      patch.description = cleanDesc;
    }
  }

  if (next.instructions !== undefined) {
    const cleanInst = next.instructions.trim();
    if (cleanInst !== (existing.instructions || '').trim()) {
      patch.instructions = cleanInst;
    }
  }

  if (next.conducted_by !== undefined) {
    const nextConductedBy = next.conducted_by?.trim() || null;
    const prevConductedBy = existing.conducted_by?.trim() || null;
    if (nextConductedBy !== prevConductedBy) {
      patch.conducted_by = nextConductedBy;
    }
  }

  if (
    next.duration_minutes !== undefined &&
    Number(next.duration_minutes) !== Number(existing.duration_minutes)
  ) {
    patch.duration_minutes = Number(next.duration_minutes);
  }

  if (
    next.total_questions_count !== undefined &&
    Number(next.total_questions_count) !== Number(existing.total_questions_count)
  ) {
    patch.total_questions_count = Number(next.total_questions_count);
  }

  if (
    next.passing_percentage !== undefined &&
    Number(next.passing_percentage) !== Number(existing.passing_percentage)
  ) {
    patch.passing_percentage = Number(next.passing_percentage);
  }

  if (
    next.include_in_global_leaderboard !== undefined &&
    Boolean(next.include_in_global_leaderboard) !==
      Boolean(existing.include_in_global_leaderboard)
  ) {
    patch.include_in_global_leaderboard = Boolean(next.include_in_global_leaderboard);
  }

  if (
    next.randomize_questions !== undefined &&
    Boolean(next.randomize_questions) !== Boolean(existing.randomize_questions)
  ) {
    patch.randomize_questions = Boolean(next.randomize_questions);
  }

  if (
    next.randomize_options !== undefined &&
    Boolean(next.randomize_options) !== Boolean(existing.randomize_options)
  ) {
    patch.randomize_options = Boolean(next.randomize_options);
  }

  if (next.event_id !== undefined) {
    const nextEvent = next.event_id || null;
    const prevEvent = existing.event_id || null;
    if (nextEvent !== prevEvent) {
      patch.event_id = nextEvent;
    }
  }

  if (next.sub_event_id !== undefined) {
    const nextSub = next.sub_event_id || null;
    const prevSub = existing.sub_event_id || null;
    if (nextSub !== prevSub) {
      patch.sub_event_id = nextSub;
    }
  }

  let eligibilityChanged = false;

  if (next.eligible_year !== undefined) {
    const nextYear = next.eligible_year || null;
    const prevYear = existing.eligible_year || null;
    if (nextYear !== prevYear) {
      patch.eligible_year = nextYear;
      eligibilityChanged = true;
    }
  }

  if (next.eligible_department !== undefined) {
    const nextDept = next.eligible_department || null;
    const prevDept = existing.eligible_department || null;
    if (nextDept !== prevDept) {
      patch.eligible_department = nextDept;
      eligibilityChanged = true;
    }
  }

  const prevSections = Array.isArray(existing.eligible_sections)
    ? existing.eligible_sections
    : [];
  const nextSections = Array.isArray(next.eligible_sections)
    ? next.eligible_sections
    : [];
  const sectionsDiffer =
    next.eligible_sections !== undefined &&
    (prevSections.length !== nextSections.length ||
      prevSections.some((s) => !nextSections.includes(s)));

  if (sectionsDiffer) {
    patch.eligible_sections = nextSections.length > 0 ? nextSections : undefined;
    // Persist null when "All Sections" is chosen so DB array stays clean like RPCs
    if (nextSections.length === 0) {
      (patch as Record<string, any>).eligible_sections = null;
    }
    eligibilityChanged = true;
  }

  if (next.eligible_section !== undefined) {
    const nextSectionLabel = next.eligible_section || null;
    const prevSectionLabel = existing.eligible_section || null;
    if (nextSectionLabel !== prevSectionLabel) {
      patch.eligible_section = nextSectionLabel;
      eligibilityChanged = true;
    }
  }

  const prevAccessMode = existing.access_mode || 'AUTHENTICATED';
  if (next.access_mode !== undefined && next.access_mode !== prevAccessMode) {
    patch.access_mode = next.access_mode;
    eligibilityChanged = true;
  }

  const resolvedPrevValMode = normalizeGuestValidationMode(existing.guest_validation_mode);
  if (next.guest_validation_mode !== undefined) {
    const resolvedNextValMode = normalizeGuestValidationMode(next.guest_validation_mode);
    if (resolvedNextValMode !== resolvedPrevValMode) {
      patch.guest_validation_mode = resolvedNextValMode;
      eligibilityChanged = true;
    }
  }

  if (next.guest_required_fields !== undefined) {
    const targetMode = normalizeGuestValidationMode(
      next.guest_validation_mode ?? existing.guest_validation_mode
    );
    const nextFields = normalizeGuestRequiredFields(next.guest_required_fields, targetMode);
    const prevFields = normalizeGuestRequiredFields(
      existing.guest_required_fields,
      resolvedPrevValMode
    );
    if (!areStringArraysEqual(nextFields, prevFields)) {
      patch.guest_required_fields = nextFields;
      eligibilityChanged = true;
    }
  }

  return {
    changed: Object.keys(patch).length > 0,
    patch,
    sectionsDiffer,
    eligibilityChanged,
  };
}
