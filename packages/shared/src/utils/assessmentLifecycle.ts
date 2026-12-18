/**
 * Authoritative Assessment Lifecycle & Status Utilities
 * Synchronizes client status calculations with authoritative PostgreSQL server time.
 * Prevents client clock skew from miscategorizing closed or upcoming assessments.
 */

import type { Assessment } from '../types/models';

let serverClockOffsetMs = 0;
let hasSyncedServerTime = false;

/**
 * Synchronizes local client time with authoritative server timestamp.
 */
export function syncServerTimeOffset(serverTimeISO?: string | null): number {
  if (!serverTimeISO) return serverClockOffsetMs;
  try {
    const serverMs = new Date(serverTimeISO).getTime();
    if (!isNaN(serverMs)) {
      serverClockOffsetMs = serverMs - Date.now();
      hasSyncedServerTime = true;
    }
  } catch (err) {
    console.warn('Failed to parse server timestamp for clock synchronization:', err);
  }
  return serverClockOffsetMs;
}

/**
 * Returns whether server time offset has been synchronized at least once.
 */
export function isServerTimeSynced(): boolean {
  return hasSyncedServerTime;
}

/**
 * Returns current authoritative Date adjusted for server clock offset.
 */
export function getAuthoritativeNow(): Date {
  return new Date(Date.now() + serverClockOffsetMs);
}

/**
 * Checks whether an assessment has reached its closing deadline or is marked CLOSED.
 */
export function isAssessmentClosedOrPastDeadline(
  asm?: Pick<Assessment, 'status' | 'end_time'> | null,
  now: Date = getAuthoritativeNow()
): boolean {
  if (!asm) return false;
  if (asm.status === 'CLOSED') return true;
  if (!asm.end_time) return false;
  const endMs = new Date(asm.end_time).getTime();
  return !isNaN(endMs) && now.getTime() >= endMs;
}

/**
 * Checks whether an assessment is published and within its scheduled active window.
 */
export function isAssessmentWithinWindow(
  asm?: Pick<Assessment, 'status' | 'start_time' | 'end_time'> | null,
  now: Date = getAuthoritativeNow()
): boolean {
  if (!asm || asm.status !== 'PUBLISHED') return false;
  const startMs = new Date(asm.start_time).getTime();
  const endMs = new Date(asm.end_time).getTime();
  if (isNaN(startMs) || isNaN(endMs)) return false;
  const nowMs = now.getTime();
  return nowMs >= startMs && nowMs < endMs;
}

/**
 * Checks whether an assessment is scheduled to start in the future.
 */
export function isAssessmentUpcoming(
  asm?: Pick<Assessment, 'status' | 'start_time'> | null,
  now: Date = getAuthoritativeNow()
): boolean {
  if (!asm || asm.status !== 'PUBLISHED') return false;
  const startMs = new Date(asm.start_time).getTime();
  return !isNaN(startMs) && now.getTime() < startMs;
}

export type AssessmentDisplayStatus =
  | 'CLOSED'
  | 'DEADLINE_REACHED'
  | 'AVAILABLE'
  | 'UPCOMING'
  | 'ARCHIVED'
  | 'DRAFT';

/**
 * Evaluates the authoritative lifecycle display status.
 */
export function getAssessmentDisplayStatus(
  asm?: Pick<Assessment, 'status' | 'start_time' | 'end_time'> | null,
  now: Date = getAuthoritativeNow()
): AssessmentDisplayStatus {
  if (!asm) return 'CLOSED';
  if (asm.status === 'ARCHIVED') return 'ARCHIVED';
  if (asm.status === 'DRAFT') return 'DRAFT';
  if (asm.status === 'CLOSED') return 'CLOSED';

  if (asm.status === 'PUBLISHED') {
    if (isAssessmentClosedOrPastDeadline(asm, now)) {
      return 'DEADLINE_REACHED';
    }
    if (isAssessmentUpcoming(asm, now)) {
      return 'UPCOMING';
    }
    if (isAssessmentWithinWindow(asm, now)) {
      return 'AVAILABLE';
    }
  }

  return 'CLOSED';
}
