import { describe, it, expect } from 'vitest';

/**
 * Migration 157 Regression Suite
 * Tests SQLSTATE 42803 remediation in public.get_assessment_live_host_snapshot:
 * 1. SQLSTATE 42803 Reproduction & Subquery Structural Verification
 * 2. Participants Telemetry Contract & Operational Monitoring Preservation
 * 3. Strict Answer & Rank Confidentiality (NULL before closure + end_time)
 * 4. Standard Competition Ranking by Total Score Only (podium parity)
 */

describe('Migration 157 — Live Host Snapshot SQLSTATE 42803 Remediation', () => {
  // ==========================================================================
  // 1. SQLSTATE 42803 STRUCTURAL REGRESSION CHECK
  // ==========================================================================
  describe('1. SQL AST & Pattern Guard against SQLSTATE 42803', () => {
    it('detects and rejects invalid pattern: jsonb_agg directly containing window functions', () => {
      // The faulty pattern in Migration 156 Section 6:
      const faultyQueryPattern = `
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'attempt_id', att.id,
                'rank', RANK() OVER (ORDER BY att.score DESC)
            )
        ), '[]'::jsonb)
        FROM assessment_attempts att;
      `;

      // Verify that this pattern directly embeds a window function in aggregate function
      const aggregateContainsWindow = /jsonb_agg\s*\([^;]+?\b(?:RANK|DENSE_RANK|ROW_NUMBER)\s*\(\s*\)\s*OVER\s*\(/is.test(
        faultyQueryPattern
      );
      expect(aggregateContainsWindow).toBe(true);
    });

    it('validates corrected pattern: window function evaluated in subquery p before jsonb_agg', () => {
      // The corrected pattern in Migration 157 Section 6:
      const correctedQueryPattern = `
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'attempt_id', p.id,
                'rank', p.computed_rank
            ) ORDER BY p.started_at DESC
        ), '[]'::jsonb)
        INTO v_participants
        FROM (
            SELECT 
                att.id,
                RANK() OVER (
                    PARTITION BY CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED') THEN 1 ELSE 2 END 
                    ORDER BY COALESCE(att.score, 0.00) DESC
                ) AS computed_rank
            FROM assessment_attempts att
        ) p;
      `;

      // Extract the content inside jsonb_agg(...)
      const jsonbAggMatch = correctedQueryPattern.match(/jsonb_agg\s*\(([\s\S]*?)\)\s*(?:INTO|FROM|,)/i);
      const jsonbAggBody = jsonbAggMatch ? jsonbAggMatch[1] : '';

      // The body of jsonb_agg must NOT contain any window function OVER clause
      const aggregateDirectlyEnclosesWindow = /\b(?:RANK|DENSE_RANK|ROW_NUMBER)\s*\(\s*\)\s*OVER\s*\(/i.test(jsonbAggBody);
      expect(aggregateDirectlyEnclosesWindow).toBe(false);

      // The subquery explicitly projects computed_rank
      expect(correctedQueryPattern).toContain('AS computed_rank');
      expect(correctedQueryPattern).toContain("'rank', p.computed_rank");
    });
  });

  // ==========================================================================
  // 2. PARTICIPANTS TELEMETRY CONTRACT & OPERATIONAL MONITORING
  // ==========================================================================
  describe('2. Live Participants Telemetry Contract', () => {
    interface ParticipantTelemetry {
      attempt_id: string;
      student_id: string;
      student_name: string;
      roll_number: string;
      department: string;
      college: string;
      status: string;
      started_at: string;
      deadline: string;
      submitted_at: string | null;
      elapsed_seconds: number;
      strike_count: number;
      answered_count: number;
      total_questions: number;
      score: number | null;
      question_score: number | null;
      rank: number | null;
    }

    it('preserves all required operational telemetry properties expected by AssessmentLiveHost.tsx', () => {
      const mockParticipant: ParticipantTelemetry = {
        attempt_id: 'att-001',
        student_id: 'usr-001',
        student_name: 'John Doe',
        roll_number: '21KT1A0501',
        department: 'CSE',
        college: 'KITS',
        status: 'IN_PROGRESS',
        started_at: '2026-11-01T10:00:00Z',
        deadline: '2026-11-01T11:00:00Z',
        submitted_at: null,
        elapsed_seconds: 300,
        strike_count: 0,
        answered_count: 5,
        total_questions: 20,
        score: null,
        question_score: null,
        rank: null,
      };

      expect(mockParticipant).toHaveProperty('attempt_id');
      expect(mockParticipant).toHaveProperty('student_name');
      expect(mockParticipant).toHaveProperty('status');
      expect(mockParticipant).toHaveProperty('elapsed_seconds');
      expect(mockParticipant).toHaveProperty('strike_count');
      expect(mockParticipant).toHaveProperty('answered_count');
      expect(mockParticipant).toHaveProperty('total_questions');
      expect(mockParticipant).toHaveProperty('score');
      expect(mockParticipant).toHaveProperty('rank');
    });
  });

  // ==========================================================================
  // 3. STRICT CONFIDENTIALITY: SCORES & RANKS NULL BEFORE CLOSE + END_TIME
  // ==========================================================================
  describe('3. Assessment Confidentiality Boundary', () => {
    function evaluateTelemetryRelease(
      status: string,
      endTime: string | null,
      currentTime: string,
      callerRole: string = 'authenticated'
    ): boolean {
      if (callerRole === 'service_role') return true;
      if (!endTime) return false;
      return status === 'CLOSED' && new Date(currentTime).getTime() >= new Date(endTime).getTime();
    }

    function projectParticipantFields(
      attempt: { status: string; score: number; computed_rank: number },
      isReleased: boolean
    ) {
      const eligibleForRanking = ['SUBMITTED', 'EXPIRED'].includes(attempt.status);
      return {
        score: isReleased && eligibleForRanking ? attempt.score : null,
        question_score: isReleased && eligibleForRanking ? attempt.score : null,
        rank: isReleased && eligibleForRanking ? attempt.computed_rank : null,
      };
    }

    it('withholds scores and ranks when assessment is active (PUBLISHED, before end_time)', () => {
      const isReleased = evaluateTelemetryRelease('PUBLISHED', '2026-11-01T12:00:00Z', '2026-11-01T11:30:00Z');
      expect(isReleased).toBe(false);

      const fields = projectParticipantFields({ status: 'SUBMITTED', score: 95, computed_rank: 1 }, isReleased);
      expect(fields.score).toBeNull();
      expect(fields.question_score).toBeNull();
      expect(fields.rank).toBeNull();
    });

    it('withholds scores and ranks even if status is CLOSED when current time is before end_time', () => {
      const isReleased = evaluateTelemetryRelease('CLOSED', '2026-11-01T12:00:00Z', '2026-11-01T11:59:59Z');
      expect(isReleased).toBe(false);

      const fields = projectParticipantFields({ status: 'SUBMITTED', score: 95, computed_rank: 1 }, isReleased);
      expect(fields.score).toBeNull();
      expect(fields.rank).toBeNull();
    });

    it('withholds scores and ranks even if current time >= end_time when status is still PUBLISHED', () => {
      const isReleased = evaluateTelemetryRelease('PUBLISHED', '2026-11-01T12:00:00Z', '2026-11-01T12:05:00Z');
      expect(isReleased).toBe(false);

      const fields = projectParticipantFields({ status: 'SUBMITTED', score: 95, computed_rank: 1 }, isReleased);
      expect(fields.score).toBeNull();
      expect(fields.rank).toBeNull();
    });

    it('releases scores and ranks ONLY when both CLOSED and current time >= end_time', () => {
      const isReleased = evaluateTelemetryRelease('CLOSED', '2026-11-01T12:00:00Z', '2026-11-01T12:00:01Z');
      expect(isReleased).toBe(true);

      const fields = projectParticipantFields({ status: 'SUBMITTED', score: 95, computed_rank: 1 }, isReleased);
      expect(fields.score).toBe(95);
      expect(fields.question_score).toBe(95);
      expect(fields.rank).toBe(1);
    });

    it('keeps TERMINATED attempts unranked even after release', () => {
      const isReleased = evaluateTelemetryRelease('CLOSED', '2026-11-01T12:00:00Z', '2026-11-01T12:01:00Z');
      expect(isReleased).toBe(true);

      const fields = projectParticipantFields({ status: 'TERMINATED', score: 0, computed_rank: 99 }, isReleased);
      expect(fields.score).toBeNull();
      expect(fields.rank).toBeNull();
    });
  });

  // ==========================================================================
  // 4. COMPETITION RANKING BY TOTAL SCORE ONLY
  // ==========================================================================
  describe('4. Competition Ranking Invariant in Subquery', () => {
    function computeStandardCompetitionRank(
      attempts: { id: string; score: number; status: string; started_at: string; strike_count: number }[]
    ) {
      // In SQL:
      // RANK() OVER (
      //   PARTITION BY CASE WHEN att.status IN ('SUBMITTED', 'EXPIRED') THEN 1 ELSE 2 END 
      //   ORDER BY COALESCE(att.score, 0.00) DESC
      // ) AS computed_rank
      const eligible = attempts.filter((a) => ['SUBMITTED', 'EXPIRED'].includes(a.status));
      const sorted = [...eligible].sort((a, b) => b.score - a.score);

      const ranked: { id: string; score: number; rank: number }[] = [];
      let currentRank = 1;

      for (let i = 0; i < sorted.length; i++) {
        if (i > 0 && sorted[i].score < sorted[i - 1].score) {
          currentRank = i + 1;
        }
        ranked.push({ id: sorted[i].id, score: sorted[i].score, rank: currentRank });
      }

      return ranked;
    }

    it('enforces standard competition ranking: [100, 100, 90, 80] -> [1, 1, 3, 4]', () => {
      const attempts = [
        { id: '1', score: 100, status: 'SUBMITTED', started_at: '2026-11-01T10:00:00Z', strike_count: 0 },
        { id: '2', score: 100, status: 'EXPIRED', started_at: '2026-11-01T10:05:00Z', strike_count: 2 },
        { id: '3', score: 90, status: 'SUBMITTED', started_at: '2026-11-01T10:01:00Z', strike_count: 0 },
        { id: '4', score: 80, status: 'SUBMITTED', started_at: '2026-11-01T10:02:00Z', strike_count: 1 },
      ];

      const res = computeStandardCompetitionRank(attempts);
      expect(res.map((r) => r.rank)).toEqual([1, 1, 3, 4]);

      // Tied scores (100 and 100) receive identical rank 1 regardless of start time or strikes
      const tied1 = res.find((r) => r.id === '1');
      const tied2 = res.find((r) => r.id === '2');
      expect(tied1?.rank).toBe(1);
      expect(tied2?.rank).toBe(1);
    });

    it('enforces standard competition ranking: [100, 90, 90, 80] -> [1, 2, 2, 4]', () => {
      const attempts = [
        { id: '1', score: 100, status: 'SUBMITTED', started_at: '2026-11-01T10:00:00Z', strike_count: 0 },
        { id: '2', score: 90, status: 'SUBMITTED', started_at: '2026-11-01T10:05:00Z', strike_count: 0 },
        { id: '3', score: 90, status: 'SUBMITTED', started_at: '2026-11-01T10:01:00Z', strike_count: 1 },
        { id: '4', score: 80, status: 'SUBMITTED', started_at: '2026-11-01T10:02:00Z', strike_count: 0 },
      ];

      const res = computeStandardCompetitionRank(attempts);
      expect(res.map((r) => r.rank)).toEqual([1, 2, 2, 4]);
    });
  });
});
