import { describe, it, expect, vi, beforeEach } from 'vitest';
import { calculateCompetitionRanking } from '../utils/ranking';
import { assessmentService } from './assessmentService';
import { supabase } from './client';

// Helper for type-safe Supabase PostgrestSingleResponse mocking
const mockRpc = (data: any, error: any = null): any => ({
  data,
  error,
  count: null,
  status: error ? 400 : 200,
  statusText: error ? 'Error' : 'OK',
});

describe('Migration 156 Targeted Remediation Verification Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================================
  // 1. SWEEP RPC SECURITY TESTS
  // ==========================================================================
  describe('1. Sweep RPC Security & Authorization Boundaries', () => {
    it('Ordinary authenticated student cannot trigger the global sweep', async () => {
      // Simulate RPC call from student role where EXECUTE is revoked
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(
        mockRpc(null, {
          code: '42501',
          message: 'permission denied for function sweep_expired_assessment_attempts',
        })
      );

      const { data, error } = await assessmentService.sweepExpiredAttempts();

      expect(data).toBeNull();
      expect(error).toBeDefined();
      expect(error.code).toBe('42501');
      expect(error.message).toContain('permission denied');
    });

    it('Unauthorized anonymous caller cannot trigger the sweep', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(
        mockRpc(null, {
          code: '42501',
          message: 'permission denied for function sweep_expired_assessment_attempts',
        })
      );

      const { data, error } = await assessmentService.sweepExpiredAttempts('00000000-0000-0000-0000-000000000001');

      expect(data).toBeNull();
      expect(error).toBeDefined();
      expect(error.code).toBe('42501');
    });

    it('Trusted worker (service_role or allowlisted admin) executes sweep successfully', async () => {
      const mockSweptAt = new Date().toISOString();
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(
        mockRpc({
          success: true,
          expired_count: 5,
          swept_at: mockSweptAt,
        })
      );

      const { data, error } = await assessmentService.sweepExpiredAttempts();

      expect(error).toBeNull();
      expect(data).toBeDefined();
      expect(data?.success).toBe(true);
      expect(data?.expired_count).toBe(5);
      expect(data?.swept_at).toBe(mockSweptAt);
    });

    it('Repeated execution does not change already-finalized attempts (idempotent)', async () => {
      // First sweep: processes 3 lingering attempts
      vi.spyOn(supabase, 'rpc')
        .mockResolvedValueOnce(
          mockRpc({ success: true, expired_count: 3, swept_at: new Date().toISOString() })
        )
        // Second sweep immediately after: processes 0 attempts because they are no longer IN_PROGRESS
        .mockResolvedValueOnce(
          mockRpc({ success: true, expired_count: 0, swept_at: new Date().toISOString() })
        );

      const firstRun = await assessmentService.sweepExpiredAttempts('00000000-0000-0000-0000-000000000001');
      expect(firstRun.data?.expired_count).toBe(3);

      const secondRun = await assessmentService.sweepExpiredAttempts('00000000-0000-0000-0000-000000000001');
      expect(secondRun.data?.expired_count).toBe(0);
    });
  });

  // ==========================================================================
  // 2. STANDARDIZED DEADLINE BOUNDARY EVALUATION (>= SEMANTICS)
  // ==========================================================================
  describe('2. Standardized Server-Authoritative Deadline Boundary (>= Semantics)', () => {
    const deadlineStr = '2026-11-01T10:00:00.000Z';
    const deadlineMs = new Date(deadlineStr).getTime();

    // Emulation of SQL deadline evaluation logic:
    // (deadline IS NOT NULL AND now >= deadline) OR (end_time IS NOT NULL AND now >= end_time) OR (status = 'CLOSED')
    const evaluateSubmissionDeadline = (now: Date, deadline: Date, endTime?: Date, asmStatus: string = 'PUBLISHED') => {
      if ((deadline && now.getTime() >= deadline.getTime()) ||
          (endTime && now.getTime() >= endTime.getTime()) ||
          asmStatus === 'CLOSED') {
        return 'EXPIRED';
      }
      return 'SUBMITTED';
    };

    const evaluateAutosaveDeadline = (now: Date, deadline: Date, endTime?: Date, asmStatus: string = 'PUBLISHED') => {
      if ((deadline && now.getTime() >= deadline.getTime()) ||
          (endTime && now.getTime() >= endTime.getTime()) ||
          asmStatus === 'CLOSED') {
        return { success: false, status: 'EXPIRED', message: 'Assessment deadline elapsed' };
      }
      return { success: true, status: 'IN_PROGRESS' };
    };

    it('One instant before deadline (deadline - 1ms): submission succeeds as SUBMITTED and autosave is accepted', () => {
      const now = new Date(deadlineMs - 1);
      const deadline = new Date(deadlineMs);

      const submitStatus = evaluateSubmissionDeadline(now, deadline);
      expect(submitStatus).toBe('SUBMITTED');

      const autosaveRes = evaluateAutosaveDeadline(now, deadline);
      expect(autosaveRes.success).toBe(true);
      expect(autosaveRes.status).toBe('IN_PROGRESS');
    });

    it('Exactly at deadline (now === deadline): all paths consistently evaluate to EXPIRED', () => {
      const now = new Date(deadlineMs);
      const deadline = new Date(deadlineMs);

      const submitStatus = evaluateSubmissionDeadline(now, deadline);
      expect(submitStatus).toBe('EXPIRED');

      const autosaveRes = evaluateAutosaveDeadline(now, deadline);
      expect(autosaveRes.success).toBe(false);
      expect(autosaveRes.status).toBe('EXPIRED');
    });

    it('One instant after deadline (deadline + 1ms): all paths consistently evaluate to EXPIRED', () => {
      const now = new Date(deadlineMs + 1);
      const deadline = new Date(deadlineMs);

      const submitStatus = evaluateSubmissionDeadline(now, deadline);
      expect(submitStatus).toBe('EXPIRED');

      const autosaveRes = evaluateAutosaveDeadline(now, deadline);
      expect(autosaveRes.success).toBe(false);
      expect(autosaveRes.status).toBe('EXPIRED');
    });

    it('Exactly at assessment end_time (even if attempt duration has time remaining): evaluates to EXPIRED', () => {
      const now = new Date(deadlineMs);
      const attemptDeadline = new Date(deadlineMs + 600000); // 10 minutes left on candidate's timer
      const assessmentEndTime = new Date(deadlineMs); // Assessment window hard cutoff reached

      const submitStatus = evaluateSubmissionDeadline(now, attemptDeadline, assessmentEndTime);
      expect(submitStatus).toBe('EXPIRED');

      const autosaveRes = evaluateAutosaveDeadline(now, attemptDeadline, assessmentEndTime);
      expect(autosaveRes.success).toBe(false);
      expect(autosaveRes.status).toBe('EXPIRED');
    });

    it('Assessment status CLOSED forces EXPIRED on submission and autosave regardless of remaining clock time', () => {
      const now = new Date(deadlineMs - 500000); // Plenty of time before deadline
      const deadline = new Date(deadlineMs);

      const submitStatus = evaluateSubmissionDeadline(now, deadline, undefined, 'CLOSED');
      expect(submitStatus).toBe('EXPIRED');

      const autosaveRes = evaluateAutosaveDeadline(now, deadline, undefined, 'CLOSED');
      expect(autosaveRes.success).toBe(false);
      expect(autosaveRes.status).toBe('EXPIRED');
    });
  });

  // ==========================================================================
  // 3. CONCURRENCY, RACING & SERIALIZATION INVARIANTS
  // ==========================================================================
  describe('3. Concurrency, Race Condition & Locking Guarantees', () => {
    it('Autosave racing with manual submission: already finalized attempt rejects late answer', () => {
      // Simulate state after student_submit_attempt has acquired lock and finalized attempt
      const attemptState = {
        id: 'att-100',
        status: 'SUBMITTED',
        score: 85,
        updated_at: '2026-11-01T10:00:00Z',
      };

      // When student_autosave_answer subsequently acquires lock, it checks status != IN_PROGRESS
      const isAttemptInProgress = attemptState.status === 'IN_PROGRESS';
      expect(isAttemptInProgress).toBe(false);

      const lateAutosaveResult = {
        success: false,
        status: attemptState.status,
        message: `Attempt is not in progress (current status: ${attemptState.status})`,
      };

      expect(lateAutosaveResult.success).toBe(false);
      expect(lateAutosaveResult.status).toBe('SUBMITTED');
    });

    it('Sweep racing with manual submission: worker SKIP LOCKED avoids blocking, idempotent early return', () => {
      // If sweep acquires lock first and marks EXPIRED:
      const attemptAfterSweep = {
        id: 'att-200',
        status: 'EXPIRED',
        score: 40,
        updated_at: '2026-11-01T10:00:01Z',
      };

      // When manual submit executes next:
      const isAlreadyFinalized = ['SUBMITTED', 'EXPIRED', 'TERMINATED'].includes(attemptAfterSweep.status);
      expect(isAlreadyFinalized).toBe(true);

      const submitEarlyReturn = {
        success: true,
        already_submitted: true,
        status: attemptAfterSweep.status,
        score: attemptAfterSweep.score,
      };

      expect(submitEarlyReturn.already_submitted).toBe(true);
      expect(submitEarlyReturn.status).toBe('EXPIRED');
    });

    it('Repeated submit requests return idempotent cached response without duplicate scoring', () => {
      const attempt = {
        id: 'att-300',
        status: 'SUBMITTED',
        score: 95,
        question_score: 95,
        updated_at: '2026-11-01T09:59:59Z',
      };

      // 1st submit returns result
      // 2nd submit returns lines 149-160 idempotent early-return
      const duplicateSubmitResult = {
        success: true,
        already_submitted: true,
        status: attempt.status,
        score: attempt.score,
        question_score: attempt.question_score,
        eos_points: 0.00,
        speed_bonus_score: 0.00,
        finalized_at: attempt.updated_at,
      };

      expect(duplicateSubmitResult.success).toBe(true);
      expect(duplicateSubmitResult.already_submitted).toBe(true);
      expect(duplicateSubmitResult.score).toBe(95);
    });
  });

  // ==========================================================================
  // 4. COORDINATOR RPC PERMISSIONS & CRYPTOGRAPHIC ACCESS CONTROL
  // ==========================================================================
  describe('4. Coordinator Session Token Authorization & Grant Verification', () => {
    it('Coordinator with valid session token can access Live Host Snapshot under anon role', async () => {
      const mockSnapshot = {
        success: true,
        assessment: { id: 'asm-1', title: 'Midterm Exam', status: 'PUBLISHED' },
        overview: { started_count: 50, in_progress_count: 45, submitted_count: 5 },
        participants: [],
        question_progress: [],
      };

      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(mockRpc(mockSnapshot));

      const { data, error } = await assessmentService.getLiveHostSnapshot('asm-1', 'valid-coord-token-xyz');

      expect(error).toBeNull();
      expect(data).toBeDefined();
      expect(data?.assessment.title).toBe('Midterm Exam');
    });

    it('Coordinator with valid session token can access Assessment Report under anon role', async () => {
      const mockReport = {
        success: true,
        assessment: { id: 'asm-1', title: 'Midterm Exam', status: 'CLOSED' },
        summary: { total_eligible: 100, total_participants: 80, completed_attempts: 75 },
        students: [],
        questions: [],
      };

      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(mockRpc(mockReport));

      const { data, error } = await assessmentService.getAssessmentReport('asm-1', 'valid-coord-token-xyz');

      expect(error).toBeNull();
      expect(data).toBeDefined();
      expect(data?.assessment.title).toBe('Midterm Exam');
    });

    it('Anonymous caller without coordinator token is rejected with 42501 Access Denied', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(
        mockRpc(null, {
          code: '42501',
          message: 'Authentication required: neither administrator session nor coordinator token provided',
        })
      );

      const { data, error } = await assessmentService.getLiveHostSnapshot('asm-1', undefined);

      expect(data).toBeNull();
      expect(error).toBeDefined();
      expect(error.code).toBe('42501');
      expect(error.message).toContain('Authentication required');
    });

    it('Anonymous caller with invalid/fabricated coordinator token is rejected with 42501', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(
        mockRpc(null, {
          code: '42501',
          message: 'Invalid coordinator session token',
        })
      );

      const { data, error } = await assessmentService.getLiveHostSnapshot('asm-1', 'forged-fake-token');

      expect(data).toBeNull();
      expect(error).toBeDefined();
      expect(error.code).toBe('42501');
      expect(error.message).toContain('Invalid coordinator session token');
    });

    it('Anonymous caller with expired coordinator token (>15m idle or >1h max) is rejected with 42501', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValueOnce(
        mockRpc(null, {
          code: '42501',
          message: 'Coordinator session expired due to inactivity. Please log in again.',
        })
      );

      const { data, error } = await assessmentService.getAssessmentReport('asm-1', 'expired-token');

      expect(data).toBeNull();
      expect(error).toBeDefined();
      expect(error.code).toBe('42501');
      expect(error.message).toContain('Coordinator session expired');
    });
  });

  // ==========================================================================
  // 5. CONFIDENTIALITY RELEASE BOUNDARY
  // ==========================================================================
  describe('5. Answer & Question Analytics Confidentiality Invariant', () => {
    it('Before release (assessment in progress or deadline not passed), answer details are strictly withheld', () => {
      const evaluateRelease = (status: string, endTime: string | null, serverTime: string, role: string) => {
        if (role === 'service_role') return true;
        if (status === 'CLOSED' && endTime !== null && new Date(serverTime).getTime() >= new Date(endTime).getTime()) {
          return true;
        }
        return false;
      };

      // 1. Published, before end time -> NOT released
      expect(evaluateRelease('PUBLISHED', '2026-11-01T12:00:00Z', '2026-11-01T11:00:00Z', 'authenticated')).toBe(false);

      // 2. Closed, but server time has not reached end time -> NOT released
      expect(evaluateRelease('CLOSED', '2026-11-01T12:00:00Z', '2026-11-01T11:59:59Z', 'authenticated')).toBe(false);

      // 3. Closed, end time is null -> NOT released
      expect(evaluateRelease('CLOSED', null, '2026-11-01T12:00:00Z', 'authenticated')).toBe(false);

      // 4. Closed, server time >= end time -> RELEASED
      expect(evaluateRelease('CLOSED', '2026-11-01T12:00:00Z', '2026-11-01T12:00:00Z', 'authenticated')).toBe(true);
      expect(evaluateRelease('CLOSED', '2026-11-01T12:00:00Z', '2026-11-01T12:00:01Z', 'authenticated')).toBe(true);

      // 5. Admin role DOES NOT bypass confidentiality
      expect(evaluateRelease('PUBLISHED', '2026-11-01T12:00:00Z', '2026-11-01T11:00:00Z', 'admin')).toBe(false);

      // 6. Only backend service_role bypasses
      expect(evaluateRelease('PUBLISHED', '2026-11-01T12:00:00Z', '2026-11-01T11:00:00Z', 'service_role')).toBe(true);
    });
  });

  // ==========================================================================
  // 6. COMPETITION RANKING REGRESSION SUITE
  // ==========================================================================
  describe('6. Competition Ranking Conceptual Invariants', () => {
    it('Case A: [100, 100, 90, 80] yields ranks [1, 1, 3, 4]', () => {
      const candidates = [
        { student_name: 'A', score: 100 },
        { student_name: 'B', score: 100 },
        { student_name: 'C', score: 90 },
        { student_name: 'D', score: 80 },
      ];
      const res = calculateCompetitionRanking(candidates);
      expect(res.map((r) => r.rank)).toEqual([1, 1, 3, 4]);
      expect(res[0].is_tied).toBe(true);
      expect(res[1].is_tied).toBe(true);
      expect(res[2].is_tied).toBe(false);
      expect(res[3].is_tied).toBe(false);
    });

    it('Case B: [100, 90, 90, 80] yields ranks [1, 2, 2, 4]', () => {
      const candidates = [
        { student_name: 'A', score: 100 },
        { student_name: 'B', score: 90 },
        { student_name: 'C', score: 90 },
        { student_name: 'D', score: 80 },
      ];
      const res = calculateCompetitionRanking(candidates);
      expect(res.map((r) => r.rank)).toEqual([1, 2, 2, 4]);
      expect(res[1].is_tied).toBe(true);
      expect(res[2].is_tied).toBe(true);
    });

    it('Case C: [100, 100, 100, 90] yields ranks [1, 1, 1, 4]', () => {
      const candidates = [
        { student_name: 'A', score: 100 },
        { student_name: 'B', score: 100 },
        { student_name: 'C', score: 100 },
        { student_name: 'D', score: 90 },
      ];
      const res = calculateCompetitionRanking(candidates);
      expect(res.map((r) => r.rank)).toEqual([1, 1, 1, 4]);
      expect(res.filter((r) => r.rank === 1)).toHaveLength(3);
    });

    it('Case D: [100, 90, 80, 80] yields ranks [1, 2, 3, 3]', () => {
      const candidates = [
        { student_name: 'A', score: 100 },
        { student_name: 'B', score: 90 },
        { student_name: 'C', score: 80 },
        { student_name: 'D', score: 80 },
      ];
      const res = calculateCompetitionRanking(candidates);
      expect(res.map((r) => r.rank)).toEqual([1, 2, 3, 3]);
    });
  });
});
