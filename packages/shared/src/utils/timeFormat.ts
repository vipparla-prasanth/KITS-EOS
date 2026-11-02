/**
 * Authoritative Elapsed Time Formatting Utilities for KITS-EOS Assessments
 * Formats duration between authoritative timestamps into readable minutes/seconds or hours/minutes/seconds.
 */

/**
 * Formats an elapsed duration in seconds into standard readable text.
 * - Under 1 hour: "02m 35s", "15m 08s"
 * - 1 hour or more: "01h 12m 40s"
 * - Missing, null, undefined, NaN, or invalid: "—"
 */
export function formatElapsedTime(seconds: number | string | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds === '') {
    return '—';
  }

  const secNum = Number(seconds);
  if (isNaN(secNum) || !isFinite(secNum) || secNum < 0) {
    return '—';
  }

  const totalSecs = Math.floor(secNum);
  const hours = Math.floor(totalSecs / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const remainingSecs = totalSecs % 60;

  const pad = (n: number) => n.toString().padStart(2, '0');

  if (hours > 0) {
    return `${pad(hours)}h ${pad(minutes)}m ${pad(remainingSecs)}s`;
  }

  return `${pad(minutes)}m ${pad(remainingSecs)}s`;
}

/**
 * Calculates and formats actual elapsed time between two ISO/Date timestamps.
 * Returns "—" if startedAt is missing or invalid.
 */
export function calculateAndFormatElapsedTime(
  startedAt: string | Date | null | undefined,
  submittedAt?: string | Date | null | undefined
): string {
  if (!startedAt) return '—';

  const startMs = new Date(startedAt).getTime();
  if (isNaN(startMs)) return '—';

  let endMs: number;
  if (submittedAt) {
    endMs = new Date(submittedAt).getTime();
    if (isNaN(endMs)) return '—';
  } else {
    endMs = Date.now();
  }

  const elapsedSecs = Math.max(0, Math.floor((endMs - startMs) / 1000));
  return formatElapsedTime(elapsedSecs);
}
