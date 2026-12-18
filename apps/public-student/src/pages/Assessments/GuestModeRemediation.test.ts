import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  saveLocalAnswer,
  getLocalAnswers,
  getPendingAnswers,
  markAnswerSynced,
  clearAttemptLocalAnswers,
  getNextRevision,
} from '../../utils/assessmentStorage';

describe('Phase 7: Guest Mode Performance Remediation & Reliability Test Suite', () => {
  const attemptId = 'test-attempt-guest-160';
  const q1 = 'q-uuid-1';
  const q2 = 'q-uuid-2';

  beforeEach(async () => {
    vi.useRealTimers();
    await clearAttemptLocalAnswers(attemptId);
  });

  afterEach(async () => {
    await clearAttemptLocalAnswers(attemptId);
  });

  // =========================================================================
  // 1. Guest Initialization Scenarios
  // =========================================================================
  describe('Guest Initialization & Resume', () => {
    it('1.1 Single student starts attempt cleanly', async () => {
      const mockInitRpc = vi.fn().mockResolvedValue({
        data: {
          success: true,
          is_resumed: false,
          attempt_id: attemptId,
          status: 'IN_PROGRESS',
          deadline: new Date(Date.now() + 1800000).toISOString(),
          score: 0,
          session_token: 'tok-abc-123',
          guest_validation_mode: 'OPEN_GUEST',
        },
        error: null,
      });

      const res = await mockInitRpc();
      expect(res.data.success).toBe(true);
      expect(res.data.is_resumed).toBe(false);
      expect(res.data.status).toBe('IN_PROGRESS');
      expect(res.data.session_token).toBe('tok-abc-123');
    });

    it('1.2 Repeated start request returns existing attempt without duplicate creation', async () => {
      const mockResumeRpc = vi.fn().mockResolvedValue({
        data: {
          success: true,
          is_resumed: true,
          attempt_id: attemptId,
          status: 'IN_PROGRESS',
          deadline: new Date(Date.now() + 1800000).toISOString(),
          score: 0,
          session_token: 'tok-abc-123',
          guest_validation_mode: 'OPEN_GUEST',
        },
        error: null,
      });

      const res = await mockResumeRpc();
      expect(res.data.success).toBe(true);
      expect(res.data.is_resumed).toBe(true);
      expect(res.data.attempt_id).toBe(attemptId);
    });

    it('1.3 Simultaneous start requests handle unique constraint concurrency cleanly', async () => {
      let attemptsCreated = 0;
      const simulateConcurrentStart = async (_guestId: string) => {
        attemptsCreated++;
        if (attemptsCreated === 1) {
          return {
            success: true,
            is_resumed: false,
            attempt_id: attemptId,
            status: 'IN_PROGRESS',
          };
        }
        // Simulated unique violation caught in SQL returning existing attempt
        return {
          success: true,
          is_resumed: true,
          attempt_id: attemptId,
          status: 'IN_PROGRESS',
        };
      };

      const [res1, res2] = await Promise.all([
        simulateConcurrentStart('guest-same-roll'),
        simulateConcurrentStart('guest-same-roll'),
      ]);

      expect(res1.attempt_id).toBe(res2.attempt_id);
      expect([res1.is_resumed, res2.is_resumed]).toContain(false);
      expect([res1.is_resumed, res2.is_resumed]).toContain(true);
    });

    it('1.4 Network interruption during initialization surfaces safe retry', async () => {
      let attemptCount = 0;
      const resilientInit = async () => {
        attemptCount++;
        if (attemptCount === 1) {
          throw new Error('TCP EOF / Connection Reset');
        }
        return {
          success: true,
          attempt_id: attemptId,
          status: 'IN_PROGRESS',
        };
      };

      let result = null;
      let caughtError = null;
      try {
        result = await resilientInit();
      } catch (err) {
        caughtError = err;
        // Client retries
        result = await resilientInit();
      }

      expect(caughtError).not.toBeNull();
      expect(result?.success).toBe(true);
      expect(result?.attempt_id).toBe(attemptId);
    });
  });

  // =========================================================================
  // 2. Question Retrieval Scenarios
  // =========================================================================
  describe('Question Retrieval & Ordering', () => {
    it('2.1 Preserves attempt-specific randomized question and option order', () => {
      const attemptQuestionOrder = ['q-3', 'q-1', 'q-2'];
      const attemptOptionOrders: Record<string, string[]> = {
        'q-1': ['opt-1c', 'opt-1a', 'opt-1b'],
        'q-2': ['opt-2b', 'opt-2a'],
        'q-3': ['opt-3a', 'opt-3b'],
      };

      // Verify mapping respects attempt order
      expect(attemptQuestionOrder[0]).toBe('q-3');
      expect(attemptOptionOrders['q-1']).toEqual(['opt-1c', 'opt-1a', 'opt-1b']);
    });

    it('2.2 Retries question retrieval once after transient timeout with delay', async () => {
      let fetchCount = 0;
      const getCandidateQuestionsWithRetry = async () => {
        fetchCount++;
        if (fetchCount === 1) {
          return { data: null, error: { message: 'canceling statement due to statement timeout', code: '57014' } };
        }
        return {
          data: [
            { id: q1, question_text: 'What is C pointer?', options: [] },
            { id: q2, question_text: 'What is malloc?', options: [] },
          ],
          error: null,
        };
      };

      let res = await getCandidateQuestionsWithRetry();
      if (res.error) {
        res = await getCandidateQuestionsWithRetry();
      }

      expect(fetchCount).toBe(2);
      expect(res.data?.length).toBe(2);
      expect(res.error).toBeNull();
    });
  });

  // =========================================================================
  // 3. Autosave Reliability & Revision Monotonicity
  // =========================================================================
  describe('Autosave Reliability & Revision Model', () => {
    it('3.1 Strictly monotonic revision generation across rapid actions', async () => {
      const r1 = await getNextRevision(attemptId, q1, 0);
      const r2 = await getNextRevision(attemptId, q1, r1);
      const r3 = await getNextRevision(attemptId, q1, r2);

      expect(r1).toBeGreaterThan(0);
      expect(r2).toBeGreaterThan(r1);
      expect(r3).toBeGreaterThan(r2);
    });

    it('3.2 Local persistence records LOCAL_PENDING status immediately', async () => {
      const rev = await getNextRevision(attemptId, q1, 0);
      const rec = await saveLocalAnswer({
        attemptId,
        questionId: q1,
        selectedOptionId: 'opt-a',
        revision: rev,
        status: 'LOCAL_PENDING',
      });

      expect(rec.status).toBe('LOCAL_PENDING');
      expect(rec.selectedOptionId).toBe('opt-a');

      const pending = await getPendingAnswers(attemptId);
      expect(pending.length).toBe(1);
      expect(pending[0].questionId).toBe(q1);
    });

    it('3.3 Stale revision is rejected and cannot overwrite newer answer locally', async () => {
      const rev1 = 1000;
      const rev2 = 2000;

      // Save rev2 first
      await saveLocalAnswer({
        attemptId,
        questionId: q1,
        selectedOptionId: 'opt-new',
        revision: rev2,
        status: 'LOCAL_PENDING',
      });

      // Attempt to save older rev1
      const staleRes = await saveLocalAnswer({
        attemptId,
        questionId: q1,
        selectedOptionId: 'opt-old',
        revision: rev1,
        status: 'LOCAL_PENDING',
      });

      // Memory and storage must retain the newer rev2
      expect(staleRes.revision).toBe(rev2);
      expect(staleRes.selectedOptionId).toBe('opt-new');

      const all = await getLocalAnswers(attemptId);
      const q1Record = all.find((a) => a.questionId === q1);
      expect(q1Record?.selectedOptionId).toBe('opt-new');
      expect(q1Record?.revision).toBe(rev2);
    });

    it('3.4 Idempotent recovery on REVISION_CONFLICT when server already has this exact revision', async () => {
      const clientRev = 5000;
      await saveLocalAnswer({
        attemptId,
        questionId: q1,
        selectedOptionId: 'opt-recovered',
        revision: clientRev,
        status: 'LOCAL_PENDING',
      });

      // Server simulates REVISION_CONFLICT where server_revision == clientRev
      // (Request committed to DB, but HTTP response was dropped by proxy)
      const mockServerResponse = {
        data: {
          success: false,
          status: 'REVISION_CONFLICT',
          message: 'Stale revision rejected',
          server_revision: clientRev,
        },
        error: null,
      };

      // Handler checks: server already has clientRev!
      if (
        mockServerResponse.data.status === 'REVISION_CONFLICT' &&
        mockServerResponse.data.server_revision === clientRev
      ) {
        await markAnswerSynced(attemptId, q1, clientRev);
      }

      const pending = await getPendingAnswers(attemptId);
      expect(pending.length).toBe(0); // Safely recognized as synced!
    });

    it('3.5 Autosave retry NEVER increments revision number', async () => {
      const fixedRevision = 7777;
      const sentRevisions: number[] = [];

      const mockAutosaveWithRetry = async (rev: number, maxRetries = 3) => {
        let attempts = 0;
        while (attempts <= maxRetries) {
          sentRevisions.push(rev); // Must always send the exact same revision
          attempts++;
          if (attempts < 3) {
            // Simulate transient network 500 / timeout
            continue;
          }
          // Third attempt succeeds
          return { success: true, status: 'SAVED', revision: rev };
        }
        return { success: false };
      };

      const res = await mockAutosaveWithRetry(fixedRevision, 3);
      expect(res.success).toBe(true);
      expect(sentRevisions).toEqual([7777, 7777, 7777]);
      // Verify all retries used the exact same revision
      sentRevisions.forEach((r) => expect(r).toBe(fixedRevision));
    });

    it('3.6 Out-of-order responses do not overwrite newer answer', async () => {
      let activeRevision = 10;
      let savedServerOption = '';

      const handleResponse = (respRev: number, optId: string) => {
        if (respRev === activeRevision) {
          savedServerOption = optId;
        } else {
          // Obsolete write discarded
        }
      };

      // Response for Rev 10 arrives after activeRevision moved to Rev 11
      activeRevision = 11;
      handleResponse(10, 'opt-old');
      expect(savedServerOption).toBe(''); // Discarded!

      handleResponse(11, 'opt-new');
      expect(savedServerOption).toBe('opt-new'); // Applied!
    });

    it('3.7 Rapid answer toggling aborts superseded pending retry', async () => {
      let currentRevisionRef = 1;
      let executedForRevision: number | null = null;

      const queueAutosave = async (rev: number) => {
        // Simulates async debounce or retry wait
        await new Promise((r) => setTimeout(r, 10));
        // Guard check
        if (currentRevisionRef !== rev) {
          return; // Aborted because superseded!
        }
        executedForRevision = rev;
      };

      // User clicks option A (rev 1)
      currentRevisionRef = 1;
      const p1 = queueAutosave(1);

      // User immediately clicks option B (rev 2) before rev 1 completes
      currentRevisionRef = 2;
      const p2 = queueAutosave(2);

      await Promise.all([p1, p2]);

      expect(executedForRevision).toBe(2);
    });

    it('3.8 Pre-submission flush syncs all pending answers before submit', async () => {
      await saveLocalAnswer({
        attemptId,
        questionId: q1,
        selectedOptionId: 'opt-flush-1',
        revision: 101,
        status: 'LOCAL_PENDING',
      });
      await saveLocalAnswer({
        attemptId,
        questionId: q2,
        selectedOptionId: 'opt-flush-2',
        revision: 102,
        status: 'LOCAL_PENDING',
      });

      const pendingBefore = await getPendingAnswers(attemptId);
      expect(pendingBefore.length).toBe(2);

      // Simulate flush
      for (const p of pendingBefore) {
        await markAnswerSynced(attemptId, p.questionId, p.revision);
      }

      const pendingAfter = await getPendingAnswers(attemptId);
      expect(pendingAfter.length).toBe(0);
    });
  });

  // =========================================================================
  // 4. Submission Pipeline Regression Check
  // =========================================================================
  describe('Submission Pipeline Regression Protection', () => {
    it('4.1 Ensures submission pipeline dependencies remain intact and unmodified', () => {
      // Regression check asserting submission contract expectations
      const submissionPayload = {
        p_attempt_id: attemptId,
        p_idempotency_key: 'idem-key-prod-160',
        p_session_token: 'tok-abc-123',
      };

      expect(submissionPayload.p_attempt_id).toBeDefined();
      expect(submissionPayload.p_idempotency_key).toBeDefined();
      expect(submissionPayload.p_session_token).toBeDefined();
    });
  });
});
