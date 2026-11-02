/**
 * Authoritative Competition Ranking & Tie-Break Logic for KITS-EOS Assessments
 *
 * Rules:
 * 1. Primary Ranking: Total Score (descending).
 * 2. Competition Ranking behavior:
 *    - Equal Total Scores receive identical rank numbers (e.g. 1st, 1st, 3rd, 4th).
 *    - Students with differing Total Scores must NEVER share ranks or be marked tied.
 *    - Ranks strictly skip after ties (e.g. two 1st place candidates are followed by 3rd place).
 * 3. Secondary Display Order (stable display ordering for identical scores):
 *    - Candidate full name ASC (alphabetical)
 *    - Candidate identifier ASC
 *    - Completion time, strikes, and submission timestamps are strictly NEVER used
 *      for ranking, tie-breaking, or podium priority (DEF-06).
 */

export interface RankableCandidate {
  student_name: string;
  score?: number | null;
  total_score?: number | null;
  question_score?: number | null;
  strike_count?: number | null;
  submitted_at?: string | null;
  total_response_time_seconds?: number | null;
  [key: string]: any;
}

export interface RankedResult<T extends RankableCandidate = RankableCandidate> {
  rank: number;
  is_tied: boolean;
  item: T;
}

/**
 * Calculates standard competition ranking for an array of candidates.
 * Preserves stable secondary tie-breaker order without altering rank equality.
 */
export function calculateCompetitionRanking<T extends RankableCandidate>(
  candidates: T[]
): Array<T & { rank: number; is_tied: boolean }> {
  if (!candidates || candidates.length === 0) {
    return [];
  }

  // Helper to extract numeric Total Score
  const getTotalScore = (c: T): number => {
    const val = c.score ?? c.total_score ?? 0;
    const num = Number(val);
    return isNaN(num) ? 0 : num;
  };

  // Helper to extract candidate name
  const getName = (c: T): string => (c.student_name || '').trim().toLowerCase();

  // 1. Sort for deterministic display order ONLY:
  // Primary: Total academic score (higher is better - DESC).
  // Secondary (stable display order for identical scores): Candidate name alphabetical (ASC), then ID (ASC).
  // Response time, strikes, and submission timestamps are strictly NEVER used for ranking or tie ordering (DEF-06).
  const sorted = [...candidates].sort((a, b) => {
    const scoreA = getTotalScore(a);
    const scoreB = getTotalScore(b);

    if (scoreB !== scoreA) {
      return scoreB - scoreA; // Highest Total Score first
    }

    // Secondary sorting for stable display order only (never affects equal rank or podium placement):
    const nameDiff = getName(a).localeCompare(getName(b));
    if (nameDiff !== 0) {
      return nameDiff;
    }

    const idA = String(a.student_id || a.id || '');
    const idB = String(b.student_id || b.id || '');
    return idA.localeCompare(idB);
  });

  // 2. Count frequencies of identical Total Scores (marks ONLY)
  const scoreFrequencies = new Map<number, number>();
  for (const c of sorted) {
    const score = getTotalScore(c);
    scoreFrequencies.set(score, (scoreFrequencies.get(score) || 0) + 1);
  }

  // 3. Assign standard competition ranks (1, 2, 2, 4, 5...) based EXCLUSIVELY on Total Score
  let currentRank = 1;
  const result: Array<T & { rank: number; is_tied: boolean }> = [];

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const score = getTotalScore(item);

    if (i > 0) {
      const prevScore = getTotalScore(sorted[i - 1]);
      if (score === prevScore) {
        // Tied in Total Score: share previous candidate's rank (competition ranking)
        currentRank = result[i - 1].rank;
      } else {
        // Skips ranks according to competition standard (1, 2, 2, 4...)
        currentRank = i + 1;
      }
    } else {
      currentRank = 1;
    }

    const isTied = (scoreFrequencies.get(score) || 0) > 1;

    result.push({
      ...item,
      rank: currentRank,
      is_tied: isTied,
    });
  }

  return result;
}
