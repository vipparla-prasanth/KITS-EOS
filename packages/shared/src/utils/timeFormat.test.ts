import { describe, it, expect } from 'vitest';
import { formatElapsedTime, calculateAndFormatElapsedTime } from './timeFormat';

describe('Authoritative Elapsed Time Formatting', () => {
  it('formats seconds into MMm SSs for durations under 1 hour', () => {
    expect(formatElapsedTime(155)).toBe('02m 35s');
    expect(formatElapsedTime(908)).toBe('15m 08s');
    expect(formatElapsedTime(0)).toBe('00m 00s');
    expect(formatElapsedTime(59)).toBe('00m 59s');
    expect(formatElapsedTime(60)).toBe('01m 00s');
  });

  it('formats seconds into HHh MMm SSs for durations of 1 hour or more', () => {
    // 1 hour, 12 minutes, 40 seconds = 3600 + 720 + 40 = 4360s
    expect(formatElapsedTime(4360)).toBe('01h 12m 40s');
    // 2 hours, 5 minutes, 3 seconds = 7200 + 300 + 3 = 7503s
    expect(formatElapsedTime(7503)).toBe('02h 05m 03s');
  });

  it('handles missing, null, undefined, and NaN values gracefully by returning "—"', () => {
    expect(formatElapsedTime(null)).toBe('—');
    expect(formatElapsedTime(undefined)).toBe('—');
    expect(formatElapsedTime(NaN)).toBe('—');
    expect(formatElapsedTime('invalid' as any)).toBe('—');
    expect(formatElapsedTime(-10)).toBe('—');
    expect(formatElapsedTime('')).toBe('—');
  });

  it('calculates duration accurately from start and submission timestamps', () => {
    const startedAt = '2026-10-31T10:00:00.000Z';
    const submittedAt = '2026-10-31T10:02:35.000Z'; // 2m 35s
    expect(calculateAndFormatElapsedTime(startedAt, submittedAt)).toBe('02m 35s');

    const submittedLater = '2026-10-31T11:12:40.000Z'; // 1h 12m 40s
    expect(calculateAndFormatElapsedTime(startedAt, submittedLater)).toBe('01h 12m 40s');
  });

  it('returns "—" if startedAt timestamp is invalid or null', () => {
    expect(calculateAndFormatElapsedTime(null, '2026-10-31T10:02:35.000Z')).toBe('—');
    expect(calculateAndFormatElapsedTime('invalid-date', '2026-10-31T10:02:35.000Z')).toBe('—');
  });
});
