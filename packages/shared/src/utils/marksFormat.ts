/**
 * Precision-safe numeric formatting and arithmetic helpers for EVALIX assessment marks.
 * Eliminates IEEE-754 floating-point display artifacts (e.g. 42.400000000000006 -> 42.4)
 * without altering or destructively rounding the underlying precision stored in the database.
 */

const SCALE_FACTOR = 1_000_000;

/**
 * Normalizes a numeric mark value to remove IEEE-754 binary representation noise
 * while preserving genuine decimal precision stored in the database.
 */
export function toCleanMarksNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) return fallback;
  const normalized = Number(num.toFixed(6));
  return Object.is(normalized, -0) ? 0 : normalized;
}

/**
 * Formats a mark value for display across Coordinator, Admin, and Student portals.
 * Examples:
 * - 42.400000000000006 -> "42.4"
 * - 25.00 -> "25"
 * - 12.75 -> "12.75"
 * - 0 -> "0"
 */
export function formatMarks(value: unknown, fallback = '0'): string {
  if (value === null || value === undefined || value === '') return fallback;
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) return fallback;
  const clean = toCleanMarksNumber(num, 0);
  return clean.toFixed(6).replace(/\.?0+$/, '');
}

/**
 * Formats an awarded / maximum marks pair cleanly (e.g. "25 / 42.4").
 */
export function formatMarksPair(awarded: unknown, max: unknown, awardedFallback = '0'): string {
  return `${formatMarks(awarded, awardedFallback)} / ${formatMarks(max, '0')}`;
}

/**
 * Computes an exact decimal sum across numeric mark values using scaled integer arithmetic
 * so binary floating-point accumulation artifacts never occur.
 */
export function sumMarks(values: ReadonlyArray<number | string | null | undefined>): number {
  let scaledTotal = 0;
  for (const val of values) {
    if (val === null || val === undefined || val === '') continue;
    const num = typeof val === 'number' ? val : Number(String(val).trim());
    if (!Number.isFinite(num)) continue;
    scaledTotal += Math.round(num * SCALE_FACTOR);
  }
  const result = scaledTotal / SCALE_FACTOR;
  return Object.is(result, -0) ? 0 : Number(result.toFixed(6));
}

/**
 * Calculates an accurate marks percentage from awarded and max marks without
 * intermediate floating-point drift.
 */
export function calculateMarksPercentage(
  awarded: unknown,
  max: unknown,
  decimals = 1
): number {
  const num = toCleanMarksNumber(awarded, 0);
  const den = toCleanMarksNumber(max, 0);
  if (den <= 0) return 0;
  const pct = (num / den) * 100;
  const factor = Math.pow(10, Math.max(0, decimals));
  return Math.round(pct * factor) / factor;
}

/**
 * Formats a percentage cleanly without trailing ".0" when whole or extraneous float noise.
 */
export function formatMarksPercentage(
  awarded: unknown,
  max: unknown,
  decimals = 1
): string {
  const pct = calculateMarksPercentage(awarded, max, decimals);
  return formatMarks(pct, '0');
}
