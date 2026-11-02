import { describe, it, expect } from 'vitest';
import { calculateCompetitionRanking } from './ranking';

describe('Standard Competition Ranking & Tie-Break Logic', () => {
  it('ranks students strictly by Total Score descending (1st, 2nd, 3rd) when scores differ', () => {
    const candidates = [
      { student_name: 'Bob', score: 85, question_score: 85 },
      { student_name: 'Alice', score: 95, question_score: 95 },
      { student_name: 'Charlie', score: 70, question_score: 70 },
    ];

    const ranked = calculateCompetitionRanking(candidates);

    expect(ranked[0].student_name).toBe('Alice');
    expect(ranked[0].rank).toBe(1);
    expect(ranked[0].is_tied).toBe(false);

    expect(ranked[1].student_name).toBe('Bob');
    expect(ranked[1].rank).toBe(2);
    expect(ranked[1].is_tied).toBe(false);

    expect(ranked[2].student_name).toBe('Charlie');
    expect(ranked[2].rank).toBe(3);
    expect(ranked[2].is_tied).toBe(false);
  });

  it('assigns identical ranks to candidates with equal scores even when completion times differ (Total Score ONLY)', () => {
    // Student A: 95, 18 min -> Rank 1
    // Student B: 90, 12 min -> Rank 2 (Tied)
    // Student C: 90, 25 min -> Rank 2 (Tied)
    // Student D: 85, 10 min -> Rank 4
    const candidates = [
      { student_name: 'Student A', score: 95, total_response_time_seconds: 18 * 60 },
      { student_name: 'Student B', score: 90, total_response_time_seconds: 12 * 60 },
      { student_name: 'Student C', score: 90, total_response_time_seconds: 25 * 60 },
      { student_name: 'Student D', score: 85, total_response_time_seconds: 10 * 60 },
    ];

    const ranked = calculateCompetitionRanking(candidates);

    // Student A
    expect(ranked[0].student_name).toBe('Student A');
    expect(ranked[0].rank).toBe(1);
    expect(ranked[0].is_tied).toBe(false);

    // Students B & C share rank 2 despite different completion times (12 min vs 25 min)
    expect(ranked[1].student_name).toBe('Student B');
    expect(ranked[1].rank).toBe(2);
    expect(ranked[1].is_tied).toBe(true);

    expect(ranked[2].student_name).toBe('Student C');
    expect(ranked[2].rank).toBe(2);
    expect(ranked[2].is_tied).toBe(true);

    // Student D receives rank 4 (skips rank 3 per standard competition ranking)
    expect(ranked[3].student_name).toBe('Student D');
    expect(ranked[3].rank).toBe(4);
    expect(ranked[3].is_tied).toBe(false);
  });

  it('assigns identical ranks to candidates with equal scores AND identical times, skipping ranks per competition rules', () => {
    // 1st: 100 in 600s
    // 2nd tied: 90 in 900s & 90 in 900s
    // Next is 4th: 80 in 1000s
    // 5th: 70 in 1100s
    const candidates = [
      { student_name: 'Student 1', score: 100, total_response_time_seconds: 600 },
      { student_name: 'Student 2A', score: 90, total_response_time_seconds: 900, strike_count: 0 },
      { student_name: 'Student 2B', score: 90, total_response_time_seconds: 900, strike_count: 1 },
      { student_name: 'Student 4', score: 80, total_response_time_seconds: 1000 },
      { student_name: 'Student 5', score: 70, total_response_time_seconds: 1100 },
    ];

    const ranked = calculateCompetitionRanking(candidates);

    expect(ranked[0].rank).toBe(1);
    expect(ranked[0].score).toBe(100);
    expect(ranked[0].is_tied).toBe(false);

    // Both score 90 with identical 900s: share Rank 2, marked tied
    expect(ranked[1].rank).toBe(2);
    expect(ranked[1].score).toBe(90);
    expect(ranked[1].is_tied).toBe(true);

    expect(ranked[2].rank).toBe(2);
    expect(ranked[2].score).toBe(90);
    expect(ranked[2].is_tied).toBe(true);

    // Standard competition ranking: skips 3 and assigns 4th
    expect(ranked[3].rank).toBe(4);
    expect(ranked[3].score).toBe(80);
    expect(ranked[3].is_tied).toBe(false);

    // Next is 5th
    expect(ranked[4].rank).toBe(5);
    expect(ranked[4].score).toBe(70);
    expect(ranked[4].is_tied).toBe(false);
  });

  it('never marks candidates as tied if their total scores differ', () => {
    const candidates = [
      { student_name: 'Candidate A', score: 100 },
      { student_name: 'Candidate B', score: 99 },
      { student_name: 'Candidate C', score: 98 },
    ];

    const ranked = calculateCompetitionRanking(candidates);

    expect(ranked.every((c) => c.is_tied === false)).toBe(true);
    expect(ranked.map((c) => c.rank)).toEqual([1, 2, 3]);
  });

  it('ranks by Total Score and NOT Question Points alone', () => {
    const candidates = [
      { student_name: 'Candidate HighQP', score: 80, question_score: 80 },
      { student_name: 'Candidate HighTotal', score: 95, question_score: 75 },
    ];

    const ranked = calculateCompetitionRanking(candidates);

    // Total Score 95 should rank #1, even though question_score is 75 < 80
    expect(ranked[0].student_name).toBe('Candidate HighTotal');
    expect(ranked[0].rank).toBe(1);
    expect(ranked[1].student_name).toBe('Candidate HighQP');
    expect(ranked[1].rank).toBe(2);
  });

  it('handles empty candidate list without throwing', () => {
    expect(calculateCompetitionRanking([])).toEqual([]);
  });

  describe('Phase 3: Podium & Leaderboard Tie Indicator Badges', () => {
    it('sets is_tied flag correctly for podium entries and runners up when tied', () => {
      const candidates = [
        { student_name: 'Winner 1', score: 100, total_response_time_seconds: 500 },
        { student_name: 'Winner 2 (Tied)', score: 100, total_response_time_seconds: 500 },
        { student_name: 'Bronze 1', score: 85, total_response_time_seconds: 600 },
        { student_name: 'Runner Up 4A (Tied)', score: 70, total_response_time_seconds: 700 },
        { student_name: 'Runner Up 4B (Tied)', score: 70, total_response_time_seconds: 700 },
        { student_name: 'Runner Up 6', score: 60, total_response_time_seconds: 800 },
      ];

      const ranked = calculateCompetitionRanking(candidates);

      // Rank 1 tied winners
      expect(ranked[0].rank).toBe(1);
      expect(ranked[0].is_tied).toBe(true);
      expect(ranked[1].rank).toBe(1);
      expect(ranked[1].is_tied).toBe(true);

      // Rank 3 (skips rank 2)
      expect(ranked[2].rank).toBe(3);
      expect(ranked[2].is_tied).toBe(false);

      // Runners up tied at rank 4
      expect(ranked[3].rank).toBe(4);
      expect(ranked[3].is_tied).toBe(true);
      expect(ranked[4].rank).toBe(4);
      expect(ranked[4].is_tied).toBe(true);

      // Runner up rank 6
      expect(ranked[5].rank).toBe(6);
      expect(ranked[5].is_tied).toBe(false);
    });
  });

  describe('Phase 13: Question Reordering Order Index Preservation', () => {
    it('recalculates sequential sort_order (1-indexed) after moving a question', () => {
      const initialQuestions = [
        { id: 'q1', question_text: 'Question 1', sort_order: 1 },
        { id: 'q2', question_text: 'Question 2', sort_order: 2 },
        { id: 'q3', question_text: 'Question 3', sort_order: 3 },
      ];

      // Simulate moving q3 to index 0 (top)
      const updated = [...initialQuestions];
      const [moved] = updated.splice(2, 1);
      updated.splice(0, 0, moved);

      const reordered = updated.map((q, idx) => ({ ...q, sort_order: idx + 1 }));

      expect(reordered[0].id).toBe('q3');
      expect(reordered[0].sort_order).toBe(1);

      expect(reordered[1].id).toBe('q1');
      expect(reordered[1].sort_order).toBe(2);

      expect(reordered[2].id).toBe('q2');
      expect(reordered[2].sort_order).toBe(3);
    });

    it('recalculates sequential sort_order after deleting a question', () => {
      const initialQuestions = [
        { id: 'q1', sort_order: 1 },
        { id: 'q2', sort_order: 2 },
        { id: 'q3', sort_order: 3 },
      ];

      // Simulate deleting q2 (index 1)
      const remaining = initialQuestions.filter((_, idx) => idx !== 1);
      const reordered = remaining.map((q, idx) => ({ ...q, sort_order: idx + 1 }));

      expect(reordered).toHaveLength(2);
      expect(reordered[0].id).toBe('q1');
      expect(reordered[0].sort_order).toBe(1);
      expect(reordered[1].id).toBe('q3');
      expect(reordered[1].sort_order).toBe(2);
    });
  });

  describe('Remediation: Equal-Score Competition Ranking & Independence from Time/Strikes (DEF-01, DEF-06)', () => {
    it('ranks candidates with equal scores as 1, 1, 3, 4 (expected competition ranking)', () => {
      const candidates = [
        { student_name: 'Student A', score: 100 },
        { student_name: 'Student B', score: 100 },
        { student_name: 'Student C', score: 90 },
        { student_name: 'Student D', score: 80 },
      ];

      const ranked = calculateCompetitionRanking(candidates);

      expect(ranked[0].score).toBe(100);
      expect(ranked[0].rank).toBe(1);
      expect(ranked[0].is_tied).toBe(true);

      expect(ranked[1].score).toBe(100);
      expect(ranked[1].rank).toBe(1);
      expect(ranked[1].is_tied).toBe(true);

      expect(ranked[2].score).toBe(90);
      expect(ranked[2].rank).toBe(3);
      expect(ranked[2].is_tied).toBe(false);

      expect(ranked[3].score).toBe(80);
      expect(ranked[3].rank).toBe(4);
      expect(ranked[3].is_tied).toBe(false);
    });

    it('does NOT use response time or strike count to change ranking or tie ordering (DEF-06)', () => {
      // Bob took 10 minutes with 5 strikes, Alice took 2 minutes with 0 strikes
      // Under DEF-06, Bob and Alice share rank 1; display order is strictly alphabetical (Alice, then Bob)
      const candidates = [
        { student_name: 'Bob', score: 100, total_response_time_seconds: 600, strike_count: 5 },
        { student_name: 'Alice', score: 100, total_response_time_seconds: 120, strike_count: 0 },
      ];

      const ranked = calculateCompetitionRanking(candidates);

      // Both receive Rank 1
      expect(ranked[0].rank).toBe(1);
      expect(ranked[0].student_name).toBe('Alice');
      expect(ranked[0].is_tied).toBe(true);

      expect(ranked[1].rank).toBe(1);
      expect(ranked[1].student_name).toBe('Bob');
      expect(ranked[1].is_tied).toBe(true);
    });

    it('stable secondary display order uses candidate ID when names are identical without using time/strikes', () => {
      const candidates = [
        { id: 'uuid-2', student_name: 'Anonymous', score: 95, total_response_time_seconds: 100 },
        { id: 'uuid-1', student_name: 'Anonymous', score: 95, total_response_time_seconds: 900 },
      ];

      const ranked = calculateCompetitionRanking(candidates);

      expect(ranked[0].id).toBe('uuid-1');
      expect(ranked[0].rank).toBe(1);
      expect(ranked[1].id).toBe('uuid-2');
      expect(ranked[1].rank).toBe(1);
    });
  });
});

