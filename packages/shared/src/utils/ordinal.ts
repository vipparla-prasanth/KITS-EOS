/**
 * Ordinal number formatting utilities for KITS-EOS results and rankings.
 */

/**
 * Returns the ordinal representation of an integer (e.g., 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th", 21 -> "21st").
 */
export function getOrdinal(n: number): string {
  if (!Number.isFinite(n) || n < 1) {
    return `${n}`;
  }
  const rounded = Math.floor(n);
  const remainder100 = rounded % 100;
  if (remainder100 >= 11 && remainder100 <= 13) {
    return `${rounded}th`;
  }
  switch (rounded % 10) {
    case 1:
      return `${rounded}st`;
    case 2:
      return `${rounded}nd`;
    case 3:
      return `${rounded}rd`;
    default:
      return `${rounded}th`;
  }
}

/**
 * Generates canonical rank labels preserving familiar Winner / Runner-Up conventions for top ranks
 * while supporting unlimited ranked positions.
 */
export function getRankLabel(rank: number, customLabel?: string | null): string {
  if (customLabel && customLabel.trim()) {
    return customLabel.trim();
  }
  if (rank === 1) return '1st Place (Winner)';
  if (rank === 2) return '2nd Place (Runner-Up)';
  if (rank === 3) return '3rd Place';
  return `${getOrdinal(rank)} Place`;
}

/**
 * Short ordinal rank label (e.g., "1st Place", "2nd Place", "4th Place").
 */
export function getRankShortLabel(rank: number): string {
  return `${getOrdinal(rank)} Place`;
}
