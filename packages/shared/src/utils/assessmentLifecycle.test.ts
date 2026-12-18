import { describe, it, expect, beforeEach } from 'vitest';
import {
  syncServerTimeOffset,
  getAuthoritativeNow,
  isAssessmentClosedOrPastDeadline,
  isAssessmentWithinWindow,
  isAssessmentUpcoming,
  getAssessmentDisplayStatus,
} from './assessmentLifecycle';

describe('assessmentLifecycle utilities', () => {
  const baseTime = new Date('2026-11-19T10:00:00Z');

  beforeEach(() => {
    // Reset offset to 0
    syncServerTimeOffset(new Date().toISOString());
  });

  it('correctly calculates server clock offset', () => {
    const futureServerTime = new Date(Date.now() + 60000).toISOString();
    const offset = syncServerTimeOffset(futureServerTime);
    expect(offset).toBeGreaterThanOrEqual(59000);
    expect(offset).toBeLessThanOrEqual(61000);
  });

  it('recognizes closed assessments by status or deadline reached', () => {
    const closedAsm = {
      status: 'CLOSED' as const,
      end_time: '2026-11-20T10:00:00Z',
    };
    expect(isAssessmentClosedOrPastDeadline(closedAsm, baseTime)).toBe(true);

    const pastDeadlineAsm = {
      status: 'PUBLISHED' as const,
      end_time: '2026-11-19T09:00:00Z',
    };
    expect(isAssessmentClosedOrPastDeadline(pastDeadlineAsm, baseTime)).toBe(true);

    const activeAsm = {
      status: 'PUBLISHED' as const,
      end_time: '2026-11-19T11:00:00Z',
    };
    expect(isAssessmentClosedOrPastDeadline(activeAsm, baseTime)).toBe(false);
  });

  it('recognizes active window for published assessments', () => {
    const asm = {
      status: 'PUBLISHED' as const,
      start_time: '2026-11-19T09:00:00Z',
      end_time: '2026-11-19T11:00:00Z',
    };
    expect(isAssessmentWithinWindow(asm, baseTime)).toBe(true);
    expect(isAssessmentUpcoming(asm, baseTime)).toBe(false);
  });

  it('recognizes upcoming assessments scheduled to start later', () => {
    const asm = {
      status: 'PUBLISHED' as const,
      start_time: '2026-11-19T11:00:00Z',
      end_time: '2026-11-19T12:00:00Z',
    };
    expect(isAssessmentUpcoming(asm, baseTime)).toBe(true);
    expect(isAssessmentWithinWindow(asm, baseTime)).toBe(false);
    expect(getAssessmentDisplayStatus(asm, baseTime)).toBe('UPCOMING');
  });

  it('returns DEADLINE_REACHED when published assessment exceeds end time', () => {
    const asm = {
      status: 'PUBLISHED' as const,
      start_time: '2026-11-19T08:00:00Z',
      end_time: '2026-11-19T09:30:00Z',
    };
    expect(getAssessmentDisplayStatus(asm, baseTime)).toBe('DEADLINE_REACHED');
  });

  it('returns CLOSED when status is CLOSED regardless of end time', () => {
    const asm = {
      status: 'CLOSED' as const,
      start_time: '2026-11-19T08:00:00Z',
      end_time: '2026-11-19T12:00:00Z',
    };
    expect(getAssessmentDisplayStatus(asm, baseTime)).toBe('CLOSED');
  });
});
