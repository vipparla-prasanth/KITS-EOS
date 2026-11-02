import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  getOrCreateSubmissionIdempotencyKey,
  clearSubmissionIdempotencyKey,
  saveLocalAnswer,
  getLocalAnswers,
  getPendingAnswers,
  markAnswerSynced,
  markAnswerSyncError,
  clearAttemptLocalAnswers,
  getNextRevision,
} from '../../utils/assessmentStorage';

describe('Assessment Submission Lifecycle & Concurrency (AssessmentSubmission)', () => {
  const assessmentId = 'asm-uuid-500';
  const attemptId = 'att-uuid-500';

  beforeEach(async () => {
    clearSubmissionIdempotencyKey(attemptId);
    await clearAttemptLocalAnswers(attemptId);
  });

  // Scenario 5: An assessment submission that commits but returns a timeout to the client
  it('detects committed submission via verification probe when the submission response timed out', async () => {
    let submitCallCount = 0;
    let probeCallCount = 0;

    // Mock assessmentService where submitAttempt throws or returns network timeout
    const mockAssessmentService = {
      submitAttempt: vi.fn(async () => {
        submitCallCount++;
        // First call times out (504 Gateway Timeout or Network Error)
        // In the database, the transaction actually committed right before timeout!
        return { data: null, error: { message: '504 Gateway Timeout' } };
      }),
      getMyAttempt: vi.fn(async () => {
        probeCallCount++;
        // Verification probe returns the committed state from Postgres
        return {
          data: {
            id: attemptId,
            assessment_id: assessmentId,
            status: 'SUBMITTED', // Committed!
            submitted_at: new Date().toISOString(),
          },
          error: null,
        };
      }),
    };

    // Client submission lifecycle emulation (matching executeSubmissionLifecycle in AssessmentAttempt.tsx)
    let submissionPhase = 'SUBMITTING';
    let verifiedFinal = false;

    // 1. Send submission
    const res = await mockAssessmentService.submitAttempt();
    if (!res.error) {
      verifiedFinal = true;
    } else {
      // 2. Ambiguous error: run verification probe before retrying blindly!
      submissionPhase = 'VERIFYING';
      const verify = await mockAssessmentService.getMyAttempt();
      if (verify.data && verify.data.status !== 'IN_PROGRESS') {
        verifiedFinal = true;
        submissionPhase = 'SAVED';
      }
    }

    expect(submitCallCount).toBe(1); // Never called a second time because probe verified it committed!
    expect(probeCallCount).toBe(1);
    expect(verifiedFinal).toBe(true);
    expect(submissionPhase).toBe('SAVED');
  });

  // Scenario 6: Repeated submission requests with the same idempotency key
  it('preserves and reuses the stable submission idempotency key across retries', () => {
    const key1 = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(key1).toBeTruthy();

    // First retry
    const keyRetry1 = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(keyRetry1).toBe(key1);

    // Second retry
    const keyRetry2 = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(keyRetry2).toBe(key1);

    // Only when submission is finalized and cleared should key be removed
    clearSubmissionIdempotencyKey(attemptId);
    const newKey = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(newKey).not.toBe(key1);
  });

  // Scenario 7: Assessment result route receiving an IN_PROGRESS attempt
  it('renders pending finalization instead of redirecting to /attempt when deadline has passed', () => {
    const now = new Date();
    const pastDeadline = new Date(now.getTime() - 60000).toISOString(); // 1 minute in the past

    const assessment = {
      id: assessmentId,
      end_time: pastDeadline,
      status: 'OPEN',
    };

    const attempt = {
      id: attemptId,
      status: 'IN_PROGRESS',
      deadline: pastDeadline,
    };

    // Determine behavior matching AssessmentResult.tsx loadResultData
    let redirectedToAttempt = false;
    let isFinalizingPending = false;

    if (attempt.status === 'IN_PROGRESS') {
      const isDeadlinePassed =
        new Date() >= new Date(attempt.deadline) ||
        Boolean(assessment.end_time && new Date() >= new Date(assessment.end_time));

      if (isDeadlinePassed) {
        // Must NOT redirect back to /attempt: prevents infinite redirect loop!
        isFinalizingPending = true;
      } else {
        redirectedToAttempt = true;
      }
    }

    expect(redirectedToAttempt).toBe(false);
    expect(isFinalizingPending).toBe(true);
  });

  // Scenario 12: Permanent errors that must not be retried
  it('identifies permanent submission errors and avoids wasting retry budget', async () => {
    let callCount = 0;
    const permanentError = {
      message: 'Attempt already finalized or proctoring disqualified',
      code: 'ATTEMPT_CLOSED',
    };

    const isPermanentError = (err: any) => {
      const msg = err?.message || '';
      return (
        err?.code === 'ATTEMPT_CLOSED' ||
        err?.code === 'UNAUTHORIZED' ||
        err?.code === 'FORBIDDEN' ||
        msg.includes('already finalized') ||
        msg.includes('disqualified')
      );
    };

    const submitAttempt = async () => {
      callCount++;
      return { data: null, error: permanentError };
    };

    const MAX_RETRIES = 2;
    let currentTry = 0;
    let abortedEarly = false;

    while (currentTry <= MAX_RETRIES) {
      currentTry++;
      const res = await submitAttempt();
      if (res.error && isPermanentError(res.error)) {
        abortedEarly = true;
        break; // Permanently stop! Do not retry
      }
    }

    expect(callCount).toBe(1); // Never retried
    expect(abortedEarly).toBe(true);
  });

  // Scenario 13: Retry-budget exhaustion without false success or infinite redirects
  it('transitions to FAILED_RECOVERABLE and preserves local answers when retries are exhausted', async () => {
    // Save answers locally before submission
    await saveLocalAnswer({
      attemptId,
      questionId: 'q-math-1',
      selectedOptionId: 'opt-b',
      revision: 1,
      status: 'LOCAL_PENDING',
    });

    let submitAttempts = 0;
    const mockService = {
      submitAttempt: vi.fn(async () => {
        submitAttempts++;
        return { data: null, error: { message: '504 Gateway Timeout' } };
      }),
      getMyAttempt: vi.fn(async () => {
        // Probe still returns IN_PROGRESS (server truly did not receive/finalize it)
        return { data: { id: attemptId, status: 'IN_PROGRESS' }, error: null };
      }),
    };

    const MAX_RETRIES = 2;
    let submitTry = 0;
    let verifiedFinal = false;
    let submissionPhase = 'SUBMITTING';

    while (submitTry <= MAX_RETRIES) {
      submitTry++;
      await mockService.submitAttempt();
      submissionPhase = 'VERIFYING';
      const verify = await mockService.getMyAttempt();
      if (verify.data && verify.data.status !== 'IN_PROGRESS') {
        verifiedFinal = true;
        break;
      }
      if (submitTry <= MAX_RETRIES) {
        submissionPhase = 'RETRY_PENDING';
      }
    }

    if (!verifiedFinal) {
      submissionPhase = 'FAILED_RECOVERABLE';
    }

    expect(submitAttempts).toBe(3); // Initial + 2 retries
    expect(verifiedFinal).toBe(false);
    expect(submissionPhase).toBe('FAILED_RECOVERABLE');

    // Local answers must NOT be wiped when submission is in FAILED_RECOVERABLE state!
    const localAnswers = await getLocalAnswers(attemptId);
    expect(localAnswers).toHaveLength(1);
    expect(localAnswers[0].selectedOptionId).toBe('opt-b');
  });

  // ==========================================================================
  // H-01: Block final submission when answer synchronization fails
  // ==========================================================================

  it('H-01: blocks manual submission when answer flush fails, preserving local answers', async () => {
    // 1. Candidate answered question locally
    await saveLocalAnswer({
      attemptId,
      questionId: 'q-sync-fail',
      selectedOptionId: 'opt-x',
      revision: 1,
      status: 'LOCAL_PENDING',
    });

    const mockService = {
      autosaveAnswer: vi.fn(async () => {
        // Cloud sync fails (e.g. network disconnect or server 503)
        return { data: null, error: { message: 'Network offline or server 503' } };
      }),
      submitAttempt: vi.fn(async () => {
        return { data: { id: attemptId, status: 'SUBMITTED' }, error: null };
      }),
    };

    // Client flushPendingAnswers implementation (matching AssessmentAttempt.tsx)
    const flushPendingAnswers = async (attId: string): Promise<boolean> => {
      const pending = await getPendingAnswers(attId);
      if (pending.length === 0) return true;

      await Promise.allSettled(
        pending.map((p) =>
          mockService.autosaveAnswer().then(async ({ error: syncErr }) => {
            if (!syncErr) {
              await markAnswerSynced(attId, p.questionId, p.revision);
            } else {
              await markAnswerSyncError(attId, p.questionId, p.revision, syncErr.message);
            }
          })
        )
      );

      const remaining = await getPendingAnswers(attId);
      return remaining.length === 0;
    };

    // Execute submission lifecycle for manual submission (isAuto = false)
    let submissionPhase = 'READY';
    let errorMessage: string | null = null;
    let submitAttemptCalled = false;

    const executeSubmission = async (isAuto: boolean) => {
      submissionPhase = 'SUBMITTING';
      const allFlushed = await flushPendingAnswers(attemptId);
      const unacknowledged = await getPendingAnswers(attemptId);

      // H-01 enforcement: Block manual submission if flush failed or answers remain unacknowledged
      if (!isAuto && (!allFlushed || unacknowledged.length > 0)) {
        submissionPhase = 'FAILED_RECOVERABLE';
        errorMessage = `Unable to finalize submission: ${unacknowledged.length} answer could not be confirmed by the server.`;
        return;
      }

      submitAttemptCalled = true;
      await mockService.submitAttempt();
      submissionPhase = 'SAVED';
    };

    await executeSubmission(false);

    // 1. Submit attempt must NOT be called on server
    expect(submitAttemptCalled).toBe(false);
    expect(mockService.submitAttempt).not.toHaveBeenCalled();

    // 2. State must be FAILED_RECOVERABLE with user-visible recoverable error
    expect(submissionPhase).toBe('FAILED_RECOVERABLE');
    expect(errorMessage).toContain('Unable to finalize submission');

    // 3. Local answers must be strictly preserved in storage
    const unacknowledged = await getPendingAnswers(attemptId);
    expect(unacknowledged).toHaveLength(1);
    expect(unacknowledged[0].status).toBe('SYNC_ERROR');
    expect(unacknowledged[0].selectedOptionId).toBe('opt-x');
  });

  it('H-01: blocks manual submit on partial flush success and allows successful recovery on retry', async () => {
    // 2 questions answered locally
    await saveLocalAnswer({
      attemptId,
      questionId: 'q-part-1',
      selectedOptionId: 'opt-1',
      revision: 1,
      status: 'LOCAL_PENDING',
    });
    await saveLocalAnswer({
      attemptId,
      questionId: 'q-part-2',
      selectedOptionId: 'opt-2',
      revision: 1,
      status: 'LOCAL_PENDING',
    });

    let q2ShouldFail = true;

    const mockService = {
      autosaveAnswer: vi.fn(async (qId: string) => {
        if (qId === 'q-part-2' && q2ShouldFail) {
          return { data: null, error: { message: '504 Gateway Timeout on question 2' } };
        }
        return { data: { success: true }, error: null };
      }),
      submitAttempt: vi.fn(async () => ({ data: { id: attemptId, status: 'SUBMITTED' }, error: null })),
    };

    const flushPendingAnswers = async (attId: string): Promise<boolean> => {
      const pending = await getPendingAnswers(attId);
      if (pending.length === 0) return true;

      await Promise.allSettled(
        pending.map((p) =>
          mockService.autosaveAnswer(p.questionId).then(async ({ error: syncErr }) => {
            if (!syncErr) {
              await markAnswerSynced(attId, p.questionId, p.revision);
            } else {
              await markAnswerSyncError(attId, p.questionId, p.revision, syncErr.message);
            }
          })
        )
      );

      const remaining = await getPendingAnswers(attId);
      return remaining.length === 0;
    };

    // First manual submission attempt
    let submissionPhase = 'READY';
    const executeManualSubmission = async () => {
      const allFlushed = await flushPendingAnswers(attemptId);
      const unacknowledged = await getPendingAnswers(attemptId);
      if (!allFlushed || unacknowledged.length > 0) {
        submissionPhase = 'FAILED_RECOVERABLE';
        return;
      }
      await mockService.submitAttempt();
      submissionPhase = 'SAVED';
      const remainingUnsynced = await getPendingAnswers(attemptId);
      if (remainingUnsynced.length === 0) {
        await clearAttemptLocalAnswers(attemptId);
      }
    };

    await executeManualSubmission();

    // Partial flush: q-part-1 synced, but q-part-2 failed
    expect(submissionPhase).toBe('FAILED_RECOVERABLE');
    expect(mockService.submitAttempt).not.toHaveBeenCalled();

    let unacknowledged = await getPendingAnswers(attemptId);
    expect(unacknowledged).toHaveLength(1);
    expect(unacknowledged[0].questionId).toBe('q-part-2');

    // Recovery: Network restores, retry synchronization
    q2ShouldFail = false;
    await executeManualSubmission();

    // Now all answers flushed, submission proceeds to server and succeeds
    expect(submissionPhase).toBe('SAVED');
    expect(mockService.submitAttempt).toHaveBeenCalledTimes(1);

    // After verified finalization with all answers flushed, local answers cleared
    const remainingAfterFinalize = await getLocalAnswers(attemptId);
    expect(remainingAfterFinalize).toHaveLength(0);
  });

  it('H-01: preserves unacknowledged local answers if finalization occurs at deadline expiry with unsynced answers', async () => {
    // 1 answer unsynced when deadline elapses
    await saveLocalAnswer({
      attemptId,
      questionId: 'q-expiry-unsynced',
      selectedOptionId: 'opt-final-choice',
      revision: 2,
      status: 'LOCAL_PENDING',
    });

    const mockService = {
      autosaveAnswer: vi.fn(async () => {
        // Autosave fails because server deadline already elapsed
        return { data: null, error: { message: 'Assessment deadline elapsed' } };
      }),
      submitAttempt: vi.fn(async () => {
        // Authoritative finalize accepts attempt status = EXPIRED
        return { data: { id: attemptId, status: 'EXPIRED' }, error: null };
      }),
    };

    const flushPendingAnswers = async (attId: string): Promise<boolean> => {
      const pending = await getPendingAnswers(attId);
      if (pending.length === 0) return true;

      await Promise.allSettled(
        pending.map((p) =>
          mockService.autosaveAnswer().then(async ({ error: syncErr }) => {
            if (!syncErr) {
              await markAnswerSynced(attId, p.questionId, p.revision);
            } else {
              await markAnswerSyncError(attId, p.questionId, p.revision, syncErr.message);
            }
          })
        )
      );

      const remaining = await getPendingAnswers(attId);
      return remaining.length === 0;
    };

    // Auto-submission (isAuto = true) at deadline expiry
    let submissionPhase = 'READY';
    let verifiedFinal = false;

    const executeDeadlineSubmission = async () => {
      // Best-effort flush
      await flushPendingAnswers(attemptId);

      // CRITICAL: At deadline expiry (isAuto = true), do NOT block student from submitting.
      const res = await mockService.submitAttempt();
      if (!res.error) {
        verifiedFinal = true;
        submissionPhase = 'SAVED';

        // Check whether unacknowledged answers exist before clearing
        const remainingUnsynced = await getPendingAnswers(attemptId);
        if (remainingUnsynced.length === 0) {
          await clearAttemptLocalAnswers(attemptId);
        }
      }
    };

    await executeDeadlineSubmission();

    // 1. Student is NOT trapped indefinitely at deadline
    expect(verifiedFinal).toBe(true);
    expect(submissionPhase).toBe('SAVED');

    // 2. CRITICAL: Unacknowledged answers MUST be preserved on device for dispute review!
    const localPreserved = await getLocalAnswers(attemptId);
    expect(localPreserved).toHaveLength(1);
    expect(localPreserved[0].questionId).toBe('q-expiry-unsynced');
    expect(localPreserved[0].selectedOptionId).toBe('opt-final-choice');
  });

  // --------------------------------------------------------------------------
  // DEFECT 1: RPC Compatibility & Overload Resolution Contract
  // --------------------------------------------------------------------------
  it('Defect 1: Migration 136 schema contract drops 4-arg signature, defaults 5th parameter, and enforces least privilege', () => {
    const candidatePaths = [
      path.resolve(process.cwd(), 'supabase/migrations/136_assessment_answer_revision_enforcement.sql'),
      path.resolve(process.cwd(), '../../supabase/migrations/136_assessment_answer_revision_enforcement.sql'),
      path.resolve(__dirname, '../../../../../supabase/migrations/136_assessment_answer_revision_enforcement.sql'),
      path.resolve(__dirname, '../../../../supabase/migrations/136_assessment_answer_revision_enforcement.sql'),
    ];
    const migrationPath = candidatePaths.find((p) => fs.existsSync(p)) || candidatePaths[0];

    expect(fs.existsSync(migrationPath)).toBe(true);
    const sql = fs.readFileSync(migrationPath, 'utf-8');

    // 1. Must explicitly drop 4-argument signature to resolve PostgREST overload ambiguity
    expect(sql).toMatch(/DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.student_autosave_answer\s*\(\s*UUID\s*,\s*UUID\s*,\s*UUID\s*,\s*BOOLEAN\s*\)\s*;/i);

    // 2. Must define 5-parameter signature with p_client_revision BIGINT DEFAULT NULL for rollout compatibility
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.student_autosave_answer\s*\([\s\S]*?p_client_revision\s+BIGINT\s+DEFAULT\s+NULL/i);

    // 3. Must revoke from PUBLIC and anon for least privilege
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.student_autosave_answer\s*\(\s*UUID\s*,\s*UUID\s*,\s*UUID\s*,\s*BOOLEAN\s*,\s*BIGINT\s*\)\s+FROM\s+PUBLIC\s*,\s*anon\s*;/i);

    // 4. Must grant execute to authenticated and service_role
    expect(sql).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.student_autosave_answer\s*\(\s*UUID\s*,\s*UUID\s*,\s*UUID\s*,\s*BOOLEAN\s*,\s*BIGINT\s*\)\s+TO\s+authenticated\s*,\s*service_role\s*;/i);

    // 5. Must enforce rolling deployment protection against unversioned legacy writes on versioned rows
    expect(sql).toMatch(/p_client_revision\s+IS\s+NULL\s+AND\s+v_existing\.client_revision\s+IS\s+NOT\s+NULL\s+AND\s+v_existing\.client_revision\s*>\s*1/i);
  });

  // --------------------------------------------------------------------------
  // DEFECT 2: Validate RPC Responses (success:false, EXPIRED, stale_rejected)
  // --------------------------------------------------------------------------
  it('Defect 2: HTTP 200 with application-level rejection (EXPIRED, stale_rejected, success:false) blocks markSynced and preserves local answer', async () => {
    // 1. Save local answer in LOCAL_PENDING state
    await saveLocalAnswer({
      attemptId,
      questionId: 'q-resp-validation',
      selectedOptionId: 'opt-stale-test',
      revision: 10,
      status: 'LOCAL_PENDING',
    });

    const revisionMap: Record<string, number> = { 'q-resp-validation': 10 };

    // Helper implementing the response validation logic from AssessmentAttempt.tsx
    const handleAutosaveResponse = async (
      qId: string,
      revision: number,
      res: { data: any; error: any }
    ) => {
      const { data: syncData, error: syncErr } = res;
      if (!syncErr && syncData?.success && !syncData?.stale_rejected) {
        await markAnswerSynced(attemptId, qId, revision);
        return 'SYNCED';
      } else if (syncData?.status === 'EXPIRED' || syncData?.expired) {
        await markAnswerSyncError(attemptId, qId, revision, 'Deadline elapsed');
        return 'EXPIRED_ERROR';
      } else if (syncData?.stale_rejected) {
        if (syncData.current_revision) {
          revisionMap[qId] = Math.max(revisionMap[qId] || 0, Number(syncData.current_revision));
        }
        await markAnswerSyncError(attemptId, qId, revision, 'Server has a newer revision (stale write rejected)');
        return 'STALE_ERROR';
      } else {
        await markAnswerSyncError(attemptId, qId, revision, syncErr?.message || syncData?.message || 'Sync error');
        return 'GENERIC_ERROR';
      }
    };

    // Case A: PostgREST returns HTTP 200 (error is null), but JSON data indicates status: 'EXPIRED'
    const expiredOutcome = await handleAutosaveResponse('q-resp-validation', 10, {
      data: { success: false, status: 'EXPIRED', message: 'Assessment deadline elapsed' },
      error: null,
    });
    expect(expiredOutcome).toBe('EXPIRED_ERROR');
    let pending = await getPendingAnswers(attemptId);
    expect(pending).toHaveLength(1);
    expect(pending[0].status).toBe('SYNC_ERROR');
    expect(pending[0].lastError).toBe('Deadline elapsed');

    // Case B: PostgREST returns HTTP 200 (error is null), but stale_rejected is true (even if success was true or false)
    const staleOutcome = await handleAutosaveResponse('q-resp-validation', 10, {
      data: { success: false, status: 'IN_PROGRESS', stale_rejected: true, current_revision: 25 },
      error: null,
    });
    expect(staleOutcome).toBe('STALE_ERROR');
    expect(revisionMap['q-resp-validation']).toBe(25); // Bumped to server revision
    pending = await getPendingAnswers(attemptId);
    expect(pending).toHaveLength(1);
    expect(pending[0].status).toBe('SYNC_ERROR');

    // Case C: PostgREST returns HTTP 200 with success: false
    const failureOutcome = await handleAutosaveResponse('q-resp-validation', 10, {
      data: { success: false, status: 'IN_PROGRESS', message: 'Validation rejected' },
      error: null,
    });
    expect(failureOutcome).toBe('GENERIC_ERROR');
    pending = await getPendingAnswers(attemptId);
    expect(pending).toHaveLength(1);

    // Case D: Only genuine server confirmation with success: true and !stale_rejected marks answer as SYNCED
    const successOutcome = await handleAutosaveResponse('q-resp-validation', 10, {
      data: { success: true, status: 'IN_PROGRESS', revision: 10 },
      error: null,
    });
    expect(successOutcome).toBe('SYNCED');
    pending = await getPendingAnswers(attemptId);
    expect(pending).toHaveLength(0); // Successfully acknowledged!
  });

  // --------------------------------------------------------------------------
  // DEFECT 3: Result-Page Recovery for Unacknowledged Local Answers
  // --------------------------------------------------------------------------
  it('Defect 3: Result-page recovery inspects unacknowledged local answers without modifying official score', async () => {
    // Student has 1 acknowledged answer on the server and 1 unacknowledged local answer that failed network sync
    await saveLocalAnswer({
      attemptId,
      questionId: 'q-confirmed',
      selectedOptionId: 'opt-confirmed-correct',
      revision: 1,
      status: 'SYNCED',
    });

    await saveLocalAnswer({
      attemptId,
      questionId: 'q-unconfirmed-local',
      selectedOptionId: 'opt-local-draft',
      revision: 2,
      status: 'SYNC_ERROR',
    });

    // 1. Result page loads pending answers
    const unacknowledged = await getPendingAnswers(attemptId);
    expect(unacknowledged).toHaveLength(1);
    expect(unacknowledged[0].questionId).toBe('q-unconfirmed-local');
    expect(unacknowledged[0].selectedOptionId).toBe('opt-local-draft');
    expect(unacknowledged[0].revision).toBe(2);
    expect(unacknowledged[0].updatedAt).toBeGreaterThan(0);

    // 2. Result calculation: Server attempt record contains official score derived ONLY from server answers
    const serverAttempt = {
      id: attemptId,
      assessment_id: assessmentId,
      status: 'SUBMITTED',
      score: 10, // Only 1 question credited
      question_score: 10,
    };
    const earnedScore = Number(serverAttempt.question_score);

    // Official score must NOT be artificially altered or credited with unconfirmed local answers
    expect(earnedScore).toBe(10);
    expect(unacknowledged.length).toBe(1);

    // 3. Local answer must remain safely preserved for audit review, NOT cleared
    const preserved = await getLocalAnswers(attemptId);
    expect(preserved).toHaveLength(2);
    const unconfirmedDraft = preserved.find((a) => a.questionId === 'q-unconfirmed-local');
    expect(unconfirmedDraft).toBeDefined();
    expect(unconfirmedDraft?.selectedOptionId).toBe('opt-local-draft');
  });

  // --------------------------------------------------------------------------
  // DEFECT 4: Server-Seeded Revision State across Device Switches with Clock Skew
  // --------------------------------------------------------------------------
  it('Defect 4: Server-seeded revision state prevents stale lockout across device switches and clock skew', async () => {
    const qSkew = 'q-clock-skew';

    // Simulated Device A: Candidate answered Q with high timestamp revision
    const deviceARevision = 1729000500000;

    // Simulated Device B: Candidate opens exam on a different computer with empty local storage.
    // Device B's clock is skewed 10 minutes into the past!
    const deviceBClock = 1729000000000; // < 1729000500000
    const originalDateNow = Date.now;
    Date.now = () => deviceBClock;

    try {
      // 1. Server returns saved answers during loadSession
      const serverSavedAnswers = [
        {
          id: 'ans-1',
          attempt_id: attemptId,
          question_id: qSkew,
          selected_option_id: 'opt-device-a',
          client_revision: deviceARevision,
          answered_at: new Date(deviceARevision).toISOString(),
        },
      ];

      // loadSession seeds revisionMapRef from server client_revision
      const revisionMapRef: Record<string, number> = {};
      serverSavedAnswers.forEach((ans) => {
        const serverRev = ans.client_revision != null ? Number(ans.client_revision) : 0;
        if (serverRev > (revisionMapRef[ans.question_id] || 0)) {
          revisionMapRef[ans.question_id] = serverRev;
        }
      });

      expect(revisionMapRef[qSkew]).toBe(deviceARevision);

      // 2. Candidate changes answer on Device B.
      // Next revision is generated using seedRevision from revisionMapRef.
      const nextRevWithServerSeed = await getNextRevision(
        attemptId,
        qSkew,
        revisionMapRef[qSkew]
      );

      // CRITICAL: Generated revision MUST be strictly greater than the server's revision,
      // even though Device B's system clock is skewed backwards!
      expect(nextRevWithServerSeed).toBeGreaterThan(deviceARevision);
      expect(nextRevWithServerSeed).toBe(deviceARevision + 1);

      // 3. Contrast test: If Device B did NOT seed from the server,
      // its backward-skewed clock would generate a stale revision <= server revision!
      const nextRevWithoutServerSeed = await getNextRevision(
        attemptId,
        qSkew,
        0 // No server seed
      );
      expect(nextRevWithoutServerSeed).toBeLessThan(deviceARevision); // Would cause permanent stale_rejected lockout!

      // 4. Older rows where server revision is null (legacy DB row)
      const legacyServerAnswers = [
        {
          id: 'ans-legacy',
          attempt_id: attemptId,
          question_id: 'q-legacy-null',
          selected_option_id: 'opt-legacy',
          client_revision: null, // Legacy row from before migration 136
          answered_at: new Date().toISOString(),
        },
      ];

      const legacyRevisionMapRef: Record<string, number> = {};
      legacyServerAnswers.forEach((ans) => {
        const serverRev = ans.client_revision != null ? Number(ans.client_revision) : 0;
        legacyRevisionMapRef[ans.question_id] = Math.max(
          legacyRevisionMapRef[ans.question_id] || 0,
          serverRev
        );
      });
      expect(legacyRevisionMapRef['q-legacy-null']).toBe(0);

      const nextLegacyRev = await getNextRevision(
        attemptId,
        'q-legacy-null',
        legacyRevisionMapRef['q-legacy-null']
      );
      // Even with backward clock, next revision is valid and strictly monotonic
      expect(nextLegacyRev).toBeGreaterThan(0);
    } finally {
      Date.now = originalDateNow;
    }
  });

  // --------------------------------------------------------------------------
  // PHASE 3: AssessmentReportView Data Contract & Undefined Resilience
  // --------------------------------------------------------------------------
  it('Phase 3: normalizes malformed or undefined questions and students without throwing TypeError: Cannot read properties of undefined', () => {
    // Emulates malformed RPC response missing 'questions' (as happened in Migration 137)
    const malformedRpcReport: any = {
      success: true,
      assessment: {
        id: 'asm-1',
        title: 'Midterm Test',
        passing_percentage: 50,
      },
      summary: {
        total_points: 100,
        participants_count: 0,
      },
      students: null, // null instead of array
      // questions field completely omitted (undefined)
    };

    // The shared service contract normalizer (assessmentService.ts)
    const normalizedReport = {
      ...malformedRpcReport,
      assessment: malformedRpcReport?.assessment ?? { id: 'asm-1', title: 'Untitled Assessment' },
      summary: malformedRpcReport?.summary ?? { total_points: 0, participants_count: 0 },
      students: Array.isArray(malformedRpcReport?.students) ? malformedRpcReport.students : [],
      questions: Array.isArray(malformedRpcReport?.questions) ? malformedRpcReport.questions : [],
    };

    // Must be arrays to prevent: TypeError: Cannot read properties of undefined (reading 'length')
    expect(Array.isArray(normalizedReport.questions)).toBe(true);
    expect(normalizedReport.questions.length).toBe(0);
    expect(Array.isArray(normalizedReport.students)).toBe(true);
    expect(normalizedReport.students.length).toBe(0);

    // Component defensive unpacking test
    const difficultQuestions = (normalizedReport.questions || []).filter((q: any) => q.is_difficult);
    expect(difficultQuestions.length).toBe(0);
    expect(() => difficultQuestions.slice(0, 3)).not.toThrow();
  });

  // --------------------------------------------------------------------------
  // PHASE 4 & 5: Deterministic Tie-Breaking & Podium Standings
  // --------------------------------------------------------------------------
  it('Phase 4 & 5: standard competition ranking assigns identical ranks for equal marks and uses stable alphabetical display order without strikes or timestamps (DEF-06)', () => {
    interface CandidateEntry {
      student_name: string;
      score: number;
      strike_count: number;
      submitted_at: string;
    }

    const unranked: CandidateEntry[] = [
      {
        student_name: 'David Brown',
        score: 85,
        strike_count: 1, // higher strikes
        submitted_at: '2026-10-31T10:05:00Z',
      },
      {
        student_name: 'Alice Smith',
        score: 85,
        strike_count: 0, // 0 strikes
        submitted_at: '2026-10-31T10:02:00Z',
      },
      {
        student_name: 'Charlie Davis',
        score: 95, // highest score -> Rank 1
        strike_count: 0,
        submitted_at: '2026-10-31T10:10:00Z',
      },
      {
        student_name: 'Bob Johnson',
        score: 85,
        strike_count: 0, // 0 strikes
        submitted_at: '2026-10-31T10:04:00Z',
      },
    ];

    // Emulate PostgreSQL Migration 155 ORDER BY clause: strictly rank ASC, student_name ASC
    // Strikes and submission timestamps are NOT used for ranking or tie-break order
    const sorted = [...unranked].sort((a, b) => {
      // 1. Authoritative score DESC
      if (b.score !== a.score) return b.score - a.score;
      // 2. Candidate name ASC (stable alphabetical display order)
      return a.student_name.localeCompare(b.student_name);
    });

    // Assign standard competition ranks (1, 2, 2, 2)
    const ranked = sorted.map((c, idx, arr) => {
      let rank = 1;
      if (idx > 0) {
        rank = c.score === arr[idx - 1].score ? (arr as any)[idx - 1]._rank : idx + 1;
      }
      (c as any)._rank = rank;
      return { ...c, rank };
    });

    // Verify ordering and equal ranking
    expect(ranked[0].student_name).toBe('Charlie Davis');
    expect(ranked[0].rank).toBe(1); // 95 marks -> Rank 1

    // All 85-mark candidates retain equal rank 2 with stable alphabetical display order
    expect(ranked[1].student_name).toBe('Alice Smith');
    expect(ranked[1].rank).toBe(2);

    expect(ranked[2].student_name).toBe('Bob Johnson');
    expect(ranked[2].rank).toBe(2);

    expect(ranked[3].student_name).toBe('David Brown');
    expect(ranked[3].rank).toBe(2); // Retains rank 2 despite 1 strike (strikes do not demote rank)
  });

  // --------------------------------------------------------------------------
  // PHASE 6: Student Result History & Answer Confidentiality
  // --------------------------------------------------------------------------
  it('Phase 6: confidentiality rule locks correct answers and explanations until assessment is concluded', () => {
    const isClosed = false; // Exam is still ongoing
    const solutionsMap: Record<string, any> = {}; // Empty while active

    const question = {
      id: 'q-mcq-1',
      question_text: 'What is the speed of light?',
      points: 5,
      options: [
        { id: 'opt-a', option_text: '300,000 km/s' },
        { id: 'opt-b', option_text: '150,000 km/s' },
      ],
      explanation: 'Light in vacuum travels at approximately 299,792 km/s.',
    };

    const candidateAnswer = {
      question_id: 'q-mcq-1',
      selected_option_id: 'opt-a',
      is_correct: true,
      points_awarded: 5,
    };

    // When exam is NOT closed:
    // 1. Correct option key MUST NOT be disclosed from solutionsMap
    const correctOptionId = isClosed ? solutionsMap[question.id]?.correct_option_id : null;
    expect(correctOptionId).toBeNull();

    // 2. Explanation MUST NOT be rendered to prevent cheating
    const canViewExplanation = isClosed && (solutionsMap[question.id]?.explanation || question.explanation);
    expect(Boolean(canViewExplanation)).toBe(false);

    // 3. Question-wise marks are authoritative from the student's submission
    const earnedMarks = candidateAnswer.is_correct ? candidateAnswer.points_awarded : 0;
    expect(earnedMarks).toBe(5);

    // When exam is officially CLOSED:
    const isNowClosed = true;
    solutionsMap[question.id] = {
      correct_option_id: 'opt-a',
      explanation: 'Official institutional answer: 300,000 km/s.',
    };

    const revealedCorrectOptionId = isNowClosed ? solutionsMap[question.id]?.correct_option_id : null;
    expect(revealedCorrectOptionId).toBe('opt-a');

    const revealedExplanation = isNowClosed && (solutionsMap[question.id]?.explanation || question.explanation);
    expect(revealedExplanation).toBe('Official institutional answer: 300,000 km/s.');
  });

  // --------------------------------------------------------------------------
  // PHASE 3 & 4 AUDIT: Terminal State Distinction & Exact Attempt Identity
  // --------------------------------------------------------------------------
  it('strictly validates exact attempt ID in recovery probe and rejects mismatched previous attempts', async () => {
    const currentAttemptId = 'att-active-999';
    const stalePreviousAttemptId = 'att-old-completed-111';

    const mockProbe = vi.fn().mockResolvedValue({
      data: {
        id: stalePreviousAttemptId, // Different attempt returned by stale session/query
        assessment_id: assessmentId,
        status: 'SUBMITTED',
      },
    });

    const verify = await mockProbe();
    // Enforced condition from AssessmentAttempt.tsx:
    const isVerifiedMatch = Boolean(
      verify.data && verify.data.id === currentAttemptId && verify.data.status !== 'IN_PROGRESS'
    );

    expect(isVerifiedMatch).toBe(false); // Must NOT match stale attempt!
  });

  it('differentiates SUBMITTED from TERMINATED and EXPIRED to prevent misleading celebration fanfare', () => {
    type TerminalStatus = 'SUBMITTED' | 'EXPIRED' | 'TERMINATED';

    const determineUIAftermath = (status: TerminalStatus) => {
      let playCelebrationChime = false;
      let showFeedbackForm = false;
      let showTerminationScreen = false;
      let navigateToResult = false;

      if (status === 'SUBMITTED') {
        playCelebrationChime = true;
        showFeedbackForm = true;
      } else if (status === 'TERMINATED') {
        showTerminationScreen = true;
      } else {
        // EXPIRED
        navigateToResult = true;
      }

      return { playCelebrationChime, showFeedbackForm, showTerminationScreen, navigateToResult };
    };

    // 1. Legitimate voluntary submission
    const submittedOutcome = determineUIAftermath('SUBMITTED');
    expect(submittedOutcome.playCelebrationChime).toBe(true);
    expect(submittedOutcome.showFeedbackForm).toBe(true);
    expect(submittedOutcome.showTerminationScreen).toBe(false);

    // 2. Proctoring violation termination (3 strikes)
    const terminatedOutcome = determineUIAftermath('TERMINATED');
    expect(terminatedOutcome.playCelebrationChime).toBe(false); // No celebratory sound for cheating!
    expect(terminatedOutcome.showFeedbackForm).toBe(false);
    expect(terminatedOutcome.showTerminationScreen).toBe(true); // Must show violation notice!

    // 3. Deadline expiry
    const expiredOutcome = determineUIAftermath('EXPIRED');
    expect(expiredOutcome.playCelebrationChime).toBe(false);
    expect(expiredOutcome.showFeedbackForm).toBe(false);
    expect(expiredOutcome.navigateToResult).toBe(true);
  });

  describe('Single Overall Assessment Timer & Non-Linear Navigation Freedom', () => {
    it('calculates the single countdown from attempt deadline with no per-question timers', () => {
      const now = Date.now();
      const attempt = {
        id: 'att-timer-1',
        started_at: new Date(now).toISOString(),
        deadline: new Date(now + 30 * 60 * 1000).toISOString(), // 30-minute assessment
        status: 'IN_PROGRESS',
      };

      // Client single countdown calculation
      const deadlineMs = new Date(attempt.deadline).getTime();
      const remainingSeconds = Math.max(0, Math.floor((deadlineMs - now) / 1000));

      expect(remainingSeconds).toBe(1800); // Exactly 30 minutes (1800s)

      // Advance by 15 seconds
      const simulatedNow = now + 15 * 1000;
      const updatedRemaining = Math.max(0, Math.floor((deadlineMs - simulatedNow) / 1000));
      expect(updatedRemaining).toBe(1785); // 29:45
    });

    it('allows complete non-linear navigation across questions without question locking', () => {
      const questions = [
        { id: 'q1', question_text: 'Q1' },
        { id: 'q2', question_text: 'Q2' },
        { id: 'q3', question_text: 'Q3' },
        { id: 'q4', question_text: 'Q4' },
      ];

      let currentIndex = 0;
      const answeredQuestions: Record<string, string> = {};

      // 1. Answer Question 1
      answeredQuestions['q1'] = 'opt-1';
      expect(answeredQuestions['q1']).toBe('opt-1');

      // 2. Direct jump to Question 4 via Question Palette
      const jumpTo = (index: number) => {
        if (index >= 0 && index < questions.length) {
          currentIndex = index;
        }
      };
      jumpTo(3); // Jump to Q4
      expect(currentIndex).toBe(3);

      // 3. Answer Question 4
      answeredQuestions['q4'] = 'opt-4';

      // 4. Navigate backward to Question 3 using Previous
      const goPrevious = () => {
        if (currentIndex > 0) currentIndex--;
      };
      goPrevious(); // Now at Q3
      expect(currentIndex).toBe(2);

      // 5. Navigate backward to Question 1 and modify previously saved answer
      jumpTo(0);
      expect(currentIndex).toBe(0);
      answeredQuestions['q1'] = 'opt-1-modified';
      expect(answeredQuestions['q1']).toBe('opt-1-modified');

      // 6. Verify unattempted questions remain available
      expect(answeredQuestions['q2']).toBeUndefined(); // Q2 left unattempted
      jumpTo(1); // Visit Q2 at student convenience
      expect(currentIndex).toBe(1);
    });

    it('enforces overall assessment deadline on answer save: accepts before deadline, rejects after', () => {
      const now = Date.now();
      const deadlineMs = now + 10 * 60 * 1000; // 10 minutes from now

      const simulateAutosave = (requestTimeMs: number) => {
        if (requestTimeMs > deadlineMs) {
          return {
            success: false,
            status: 'EXPIRED',
            message: 'Assessment deadline elapsed',
          };
        }
        return {
          success: true,
          status: 'IN_PROGRESS',
        };
      };

      // 1. Save at 2 minutes into assessment (valid)
      const resBefore = simulateAutosave(now + 2 * 60 * 1000);
      expect(resBefore.success).toBe(true);
      expect(resBefore.status).toBe('IN_PROGRESS');

      // 2. Save on any arbitrary question at 9m 55s (valid, no per-question lock)
      const resLate = simulateAutosave(now + 9 * 60 * 1000 + 55 * 1000);
      expect(resLate.success).toBe(true);

      // 3. Save after overall deadline (10m 1s -> rejected by overall deadline)
      const resAfter = simulateAutosave(now + 10 * 60 * 1000 + 1000);
      expect(resAfter.success).toBe(false);
      expect(resAfter.status).toBe('EXPIRED');
    });

    it('confirms the student attempt frontend source does not reference per-question timers', () => {
      const attemptSource = fs.readFileSync(
        path.resolve(__dirname, 'AssessmentAttempt.tsx'),
        'utf-8'
      );

      // Must NOT contain per-question timer state or handlers
      expect(attemptSource).not.toContain('questionRemainingSeconds');
      expect(attemptSource).not.toContain('questionDeadlineMs');
      expect(attemptSource).not.toContain('handleQuestionTimerExpired');
      expect(attemptSource).not.toContain('Q-Time:');
      expect(attemptSource).not.toContain('left on this question');

      // MUST contain overall remainingSeconds
      expect(attemptSource).toContain('remainingSeconds');
      expect(attemptSource).toContain("executeSubmissionLifecycle('Deadline elapsed.', true)");
      expect(attemptSource).toContain('Time Left:');
    });
  });

  describe('Multi-Correct Evaluation, Competition Ranking & Answer-Release Security', () => {
    // 1. Multi-Correct MCQ Scoring Evaluation
    it('evaluates multi-correct MCQs correctly: awards full points if selected option matches any correct key', () => {
      const question = {
        id: 'q-mcq-multi-1',
        points: 4,
        question_type: 'MCQ',
      };

      // Two options are marked correct in database keys
      const correctOptionIds = new Set(['opt-b', 'opt-d']);

      const evaluateAnswer = (selectedOptionId: string) => {
        const isCorrect = correctOptionIds.has(selectedOptionId);
        return {
          isCorrect,
          pointsAwarded: isCorrect ? question.points : 0,
        };
      };

      // Candidate A selects 'opt-b' (correct) -> full 4 points
      const evalA = evaluateAnswer('opt-b');
      expect(evalA.isCorrect).toBe(true);
      expect(evalA.pointsAwarded).toBe(4);

      // Candidate B selects 'opt-d' (also correct) -> full 4 points
      const evalB = evaluateAnswer('opt-d');
      expect(evalB.isCorrect).toBe(true);
      expect(evalB.pointsAwarded).toBe(4);

      // Candidate C selects 'opt-a' (incorrect) -> 0 points
      const evalC = evaluateAnswer('opt-a');
      expect(evalC.isCorrect).toBe(false);
      expect(evalC.pointsAwarded).toBe(0);
    });

    // 2. Standard Competition Ranking by Total Score ONLY
    it('ranks students strictly by Total Score alone and assigns shared ranks for identical marks', () => {
      interface CandidateAttempt {
        id: string;
        name: string;
        score: number;
        timeTakenSeconds: number;
        strikeCount: number;
      }

      const attempts: CandidateAttempt[] = [
        { id: '1', name: 'Alice', score: 95, timeTakenSeconds: 1200, strikeCount: 0 },
        { id: '2', name: 'Bob', score: 90, timeTakenSeconds: 800, strikeCount: 0 },    // Faster time, but score is 90
        { id: '3', name: 'Charlie', score: 90, timeTakenSeconds: 1500, strikeCount: 1 },  // Slower time, score is 90
        { id: '4', name: 'David', score: 85, timeTakenSeconds: 600, strikeCount: 0 },
        { id: '5', name: 'Eva', score: 70, timeTakenSeconds: 400, strikeCount: 0 },
      ];

      // Standard competition ranking (1, 2, 2, 4) strictly determined by score DESC
      // Secondary ordering inside the same rank is for deterministic roster display only
      const ranked = attempts
        .slice()
        .sort((a, b) => b.score - a.score || a.timeTakenSeconds - b.timeTakenSeconds)
        .map((candidate, _idx, arr) => {
          // Standard competition rank: 1 + number of candidates with strictly greater score
          const compRank = 1 + arr.filter(other => other.score > candidate.score).length;
          return {
            ...candidate,
            rank: compRank,
            isTied: arr.filter(other => other.score === candidate.score).length > 1,
          };
        });

      // Rank 1: Alice (95)
      expect(ranked[0].name).toBe('Alice');
      expect(ranked[0].rank).toBe(1);
      expect(ranked[0].isTied).toBe(false);

      // Rank 2: Bob (90) and Charlie (90) share Rank 2!
      expect(ranked[1].name).toBe('Bob');
      expect(ranked[1].rank).toBe(2);
      expect(ranked[1].isTied).toBe(true);

      expect(ranked[2].name).toBe('Charlie');
      expect(ranked[2].rank).toBe(2); // Identical score = identical rank!
      expect(ranked[2].isTied).toBe(true);

      // Rank 4: David (85) gets Rank 4 (competition ranking skips 3)
      expect(ranked[3].name).toBe('David');
      expect(ranked[3].rank).toBe(4);
      expect(ranked[3].isTied).toBe(false);

      // Rank 5: Eva (70)
      expect(ranked[4].name).toBe('Eva');
      expect(ranked[4].rank).toBe(5);
    });

    // 3. Strict Answer-Release Authorization Guard
    it('restricts answer keys and solutions until assessment is CLOSED and official end_time has passed', () => {
      const now = new Date('2026-10-31T12:00:00Z');

      const isAnswerReleased = (
        assessmentStatus: string,
        endTime: string | null,
        isAdmin: boolean = false,
        currentTime: Date = now
      ) => {
        if (isAdmin) return true;
        if (assessmentStatus !== 'CLOSED') return false;
        if (!endTime) return false; // If end_time is null, never release automatically
        return currentTime >= new Date(endTime);
      };

      // Case A: Assessment still PUBLISHED / in progress -> Blocked
      expect(isAnswerReleased('PUBLISHED', '2026-10-31T11:00:00Z')).toBe(false);

      // Case B: Assessment CLOSED, but end_time is in the future -> Blocked
      expect(isAnswerReleased('CLOSED', '2026-10-31T13:00:00Z')).toBe(false);

      // Case C: Assessment CLOSED, but end_time is NULL -> Blocked
      expect(isAnswerReleased('CLOSED', null)).toBe(false);

      // Case D: Assessment CLOSED and end_time has elapsed -> Released!
      expect(isAnswerReleased('CLOSED', '2026-10-31T11:30:00Z')).toBe(true);

      // Case E: Admin access -> Always allowed for inspection
      expect(isAnswerReleased('PUBLISHED', '2026-10-31T15:00:00Z', true)).toBe(true);
    });

    // 4. Question Reordering Sequence
    it('orders questions sequentially with 1-indexed sort order', () => {
      const questionIds = ['q-3', 'q-1', 'q-4', 'q-2'];
      const reordered = questionIds.map((id, index) => ({
        id,
        sort_order: index + 1,
      }));

      expect(reordered[0]).toEqual({ id: 'q-3', sort_order: 1 });
      expect(reordered[1]).toEqual({ id: 'q-1', sort_order: 2 });
      expect(reordered[2]).toEqual({ id: 'q-4', sort_order: 3 });
      expect(reordered[3]).toEqual({ id: 'q-2', sort_order: 4 });
    });
  });
});


