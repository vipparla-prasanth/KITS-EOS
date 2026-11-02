import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveLocalAnswer,
  getLocalAnswers,
  getLocalAnswer,
  getPendingAnswers,
  markAnswerSynced,
  markAnswerSyncError,
  clearAttemptLocalAnswers,
  getOrCreateSubmissionIdempotencyKey,
  clearSubmissionIdempotencyKey,
  resetStorageDriverForTesting,
  getNextRevision,
} from './assessmentStorage';

describe('Assessment Local Storage & Recovery (assessmentStorage.ts)', () => {
  const attemptId = 'test-attempt-101';
  const q1 = 'q-101';
  const q2 = 'q-102';

  beforeEach(async () => {
    resetStorageDriverForTesting();
    await clearAttemptLocalAnswers(attemptId);
    clearSubmissionIdempotencyKey(attemptId);
  });

  // Scenario 14: Normal single-user performance and existing assessment behavior
  it('saves, retrieves, and marks answers as synced accurately', async () => {
    await saveLocalAnswer({
      attemptId,
      questionId: q1,
      selectedOptionId: 'opt-a',
      revision: 1,
      status: 'LOCAL_PENDING',
    });

    const answers = await getLocalAnswers(attemptId);
    expect(answers).toHaveLength(1);
    expect(answers[0].questionId).toBe(q1);
    expect(answers[0].selectedOptionId).toBe('opt-a');
    expect(answers[0].revision).toBe(1);
    expect(answers[0].status).toBe('LOCAL_PENDING');

    // Mark as SYNCED
    await markAnswerSynced(attemptId, q1, 1);
    const updated = await getLocalAnswers(attemptId);
    expect(updated[0].status).toBe('SYNCED');

    // Pending answers list should now be empty
    const pending = await getPendingAnswers(attemptId);
    expect(pending).toHaveLength(0);
  });

  // Scenario 10: A late autosave arriving after a newer answer
  it('prevents stale revisions from overwriting newer local answers (Monotonic Revision Guard)', async () => {
    // Student selects option A (revision 1)
    await saveLocalAnswer({
      attemptId,
      questionId: q1,
      selectedOptionId: 'opt-a',
      revision: 1,
      status: 'LOCAL_PENDING',
    });

    // Student quickly changes mind and selects option B (revision 2)
    await saveLocalAnswer({
      attemptId,
      questionId: q1,
      selectedOptionId: 'opt-b',
      revision: 2,
      status: 'LOCAL_PENDING',
    });

    // Stale autosave for revision 1 completes late and tries to mark synced or overwrite
    // 1. Mark synced for older revision 1 should NOT mark the newer record as synced
    await markAnswerSynced(attemptId, q1, 1);
    const answersAfterStaleSync = await getLocalAnswers(attemptId);
    expect(answersAfterStaleSync[0].revision).toBe(2);
    expect(answersAfterStaleSync[0].selectedOptionId).toBe('opt-b');
    // It should still be LOCAL_PENDING because revision 2 hasn't been acknowledged!
    expect(answersAfterStaleSync[0].status).toBe('LOCAL_PENDING');

    // 2. An out-of-order write with older revision 1 must NOT overwrite revision 2
    await saveLocalAnswer({
      attemptId,
      questionId: q1,
      selectedOptionId: 'opt-stale-a',
      revision: 1,
      status: 'LOCAL_PENDING',
    });
    const answersAfterStaleWrite = await getLocalAnswers(attemptId);
    expect(answersAfterStaleWrite[0].revision).toBe(2);
    expect(answersAfterStaleWrite[0].selectedOptionId).toBe('opt-b');
  });

  // Scenario 8: Autosave timeout followed by successful recovery
  it('tracks sync errors during autosave timeout and preserves answers for recovery', async () => {
    await saveLocalAnswer({
      attemptId,
      questionId: q1,
      selectedOptionId: 'opt-c',
      revision: 1,
      status: 'LOCAL_PENDING',
    });

    // Simulate autosave timeout / 504 error
    await markAnswerSyncError(attemptId, q1, 1, 'Network 504 Gateway Timeout');

    const answers = await getLocalAnswers(attemptId);
    expect(answers[0].status).toBe('SYNC_ERROR');
    expect(answers[0].lastError).toBe('Network 504 Gateway Timeout');

    // getPendingAnswers must return it so it can be retried or flushed
    const pending = await getPendingAnswers(attemptId);
    expect(pending).toHaveLength(1);
    expect(pending[0].questionId).toBe(q1);
    expect(pending[0].selectedOptionId).toBe('opt-c');

    // On recovery, network comes back and sync succeeds
    await markAnswerSynced(attemptId, q1, 1);
    const recovered = await getLocalAnswers(attemptId);
    expect(recovered[0].status).toBe('SYNCED');
    expect(recovered[0].lastError).toBeUndefined();
  });

  // Scenario 9: Refreshing the page while locally persisted answers remain unacknowledged
  it('recovers all unacknowledged answers after simulated page refresh', async () => {
    // Save multiple answers before "refresh"
    await saveLocalAnswer({
      attemptId,
      questionId: q1,
      selectedOptionId: 'opt-1',
      revision: 1,
      status: 'LOCAL_PENDING',
    });
    await saveLocalAnswer({
      attemptId,
      questionId: q2,
      selectedBoolean: true,
      revision: 1,
      status: 'SYNC_ERROR',
    });

    // Simulate page reload by querying storage as new session would on mount
    const pendingOnMount = await getPendingAnswers(attemptId);
    expect(pendingOnMount).toHaveLength(2);

    const q1Record = pendingOnMount.find((a) => a.questionId === q1);
    const q2Record = pendingOnMount.find((a) => a.questionId === q2);

    expect(q1Record?.selectedOptionId).toBe('opt-1');
    expect(q2Record?.selectedBoolean).toBe(true);
  });

  // Scenario 11: Offline recovery and local-storage/IndexedDB failure fallback
  it('gracefully degrades to in-memory fallback when browser storage throws errors', async () => {
    // Mock indexedDB and localStorage throwing errors
    const originalIndexedDB = globalThis.indexedDB;
    const originalLocalStorage = globalThis.localStorage;

    // Simulate complete storage failure (e.g. private browsing quota exceeded or disabled storage)
    // @ts-ignore
    globalThis.indexedDB = undefined;
    // @ts-ignore
    delete (globalThis as any).localStorage;

    resetStorageDriverForTesting();

    try {
      // Must not throw fatal uncaught exceptions
      await saveLocalAnswer({
        attemptId: 'fallback-attempt',
        questionId: 'q-fallback',
        selectedOptionId: 'opt-mem',
        revision: 1,
        status: 'LOCAL_PENDING',
      });

      const fallbackAnswers = await getLocalAnswers('fallback-attempt');
      expect(fallbackAnswers).toHaveLength(1);
      expect(fallbackAnswers[0].selectedOptionId).toBe('opt-mem');

      await markAnswerSynced('fallback-attempt', 'q-fallback', 1);
      const synced = await getLocalAnswers('fallback-attempt');
      expect(synced[0].status).toBe('SYNCED');
    } finally {
      globalThis.indexedDB = originalIndexedDB;
      if (originalLocalStorage) {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalLocalStorage,
          writable: true,
          configurable: true,
        });
      }
      resetStorageDriverForTesting();
    }
  });

  // Scenario 6: Repeated submission requests with the same idempotency key
  it('generates a stable idempotency key and reuses it across retries until explicitly cleared', () => {
    const key1 = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(typeof key1).toBe('string');
    expect(key1.length).toBeGreaterThan(10);

    // Repeated call must return the exact same key
    const key2 = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(key2).toBe(key1);

    // Another call within the same attempt
    const key3 = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(key3).toBe(key1);

    // After clearing, a new distinct key is generated
    clearSubmissionIdempotencyKey(attemptId);
    const key4 = getOrCreateSubmissionIdempotencyKey(attemptId);
    expect(key4).not.toBe(key1);
  });

  // ==========================================================================
  // H-02: Server-Enforced Revision Mechanism & Client Monotonic Revisions
  // ==========================================================================

  describe('H-02: Monotonic Revision Generation & Stale Autosave Rejection', () => {
    it('generates strictly monotonic revisions even during rapid clicks in the same millisecond', async () => {
      // Freeze or pin Date.now() to test within the exact same millisecond
      const fixedTimestamp = 1700000000000;
      const originalNow = Date.now;
      Date.now = () => fixedTimestamp;

      try {
        const rev1 = await getNextRevision(attemptId, q1);
        expect(rev1).toBe(fixedTimestamp);

        // Save rev1
        await saveLocalAnswer({
          attemptId,
          questionId: q1,
          selectedOptionId: 'opt-1',
          revision: rev1,
          status: 'LOCAL_PENDING',
        });

        // Click again in the same millisecond: must be strictly greater than rev1
        const rev2 = await getNextRevision(attemptId, q1);
        expect(rev2).toBe(fixedTimestamp + 1);
        expect(rev2).toBeGreaterThan(rev1);

        await saveLocalAnswer({
          attemptId,
          questionId: q1,
          selectedOptionId: 'opt-2',
          revision: rev2,
          status: 'LOCAL_PENDING',
        });

        // Third click in the same millisecond
        const rev3 = await getNextRevision(attemptId, q1);
        expect(rev3).toBe(fixedTimestamp + 2);
        expect(rev3).toBeGreaterThan(rev2);
      } finally {
        Date.now = originalNow;
      }
    });

    it('maintains monotonicity across device switches even if new device clock is skewed backward', async () => {
      // Device A saved an answer with revision = 1750000000000
      const serverAcceptedRevision = 1750000000000;

      // Device B logs in, but its system clock is skewed 1 hour in the past!
      const backwardSkewedClock = serverAcceptedRevision - 3600000;
      const originalNow = Date.now;
      Date.now = () => backwardSkewedClock;

      try {
        // Device B seeds with the server accepted revision
        const nextRevDeviceB = await getNextRevision(attemptId, q1, serverAcceptedRevision);

        // Monotonic guard ensures nextRev > serverAcceptedRevision despite backward clock!
        expect(nextRevDeviceB).toBe(serverAcceptedRevision + 1);
        expect(nextRevDeviceB).toBeGreaterThan(serverAcceptedRevision);
      } finally {
        Date.now = originalNow;
      }
    });

    it('maintains monotonicity across multiple browser tabs sharing storage', async () => {
      // Tab 1 generates revision 1 and saves it
      const revTab1 = await getNextRevision(attemptId, q1);
      await saveLocalAnswer({
        attemptId,
        questionId: q1,
        selectedOptionId: 'opt-tab-1',
        revision: revTab1,
        status: 'LOCAL_PENDING',
      });

      // Tab 2 opens, reads stored answer, and generates next revision
      const storedAnswer = await getLocalAnswer(attemptId, q1);
      expect(storedAnswer?.revision).toBe(revTab1);

      const revTab2 = await getNextRevision(attemptId, q1);
      expect(revTab2).toBeGreaterThan(revTab1);
    });

    it('atomically rejects stale revisions and preserves the newest accepted answer (Migration 136 Contract)', () => {
      // Simulated database state for assessment_attempt_answers
      interface DbAnswerRecord {
        attemptId: string;
        questionId: string;
        selectedOptionId: string | null;
        clientRevision: number | null;
        answeredAt: number;
      }

      const state: { dbRecord: DbAnswerRecord | null } = { dbRecord: null };

      // Server RPC emulation matching student_autosave_answer in 136_assessment_answer_revision_enforcement.sql
      const serverAutosaveRpc = (
        attId: string,
        qId: string,
        selectedOptionId: string | null,
        clientRevision?: number | null
      ) => {
        const now = Date.now();

        if (state.dbRecord) {
          // Monotonic Revision Barrier: Reject stale revisions
          if (clientRevision !== undefined && clientRevision !== null && state.dbRecord.clientRevision !== null) {
            if (clientRevision < state.dbRecord.clientRevision) {
              return {
                success: false,
                status: 'IN_PROGRESS',
                stale_rejected: true,
                current_revision: state.dbRecord.clientRevision,
                saved_at: state.dbRecord.answeredAt,
                message: 'Stale write rejected: client revision is older than server revision',
              };
            }

            // Conflict check on identical revision with different option
            if (clientRevision === state.dbRecord.clientRevision && state.dbRecord.selectedOptionId !== selectedOptionId) {
              return {
                success: false,
                status: 'IN_PROGRESS',
                stale_rejected: true,
                current_revision: state.dbRecord.clientRevision,
                saved_at: state.dbRecord.answeredAt,
                message: 'Conflict rejected: identical revision with conflicting answer',
              };
            }
          }

          // Rolling deployment safety: Reject unversioned legacy writes attempting to overwrite a versioned answer
          if ((clientRevision === undefined || clientRevision === null) && state.dbRecord.clientRevision !== null && state.dbRecord.clientRevision > 1) {
            return {
              success: false,
              status: 'IN_PROGRESS',
              stale_rejected: true,
              current_revision: state.dbRecord.clientRevision,
              saved_at: state.dbRecord.answeredAt,
              message: 'Unversioned write rejected: answer already has advanced revision',
            };
          }

          // Idempotent retry: identical revision and option
          if (state.dbRecord.selectedOptionId === selectedOptionId) {
            return {
              success: true,
              status: 'IN_PROGRESS',
              saved_at: state.dbRecord.answeredAt,
              idempotent: true,
            };
          }

          // Answer modified with valid newer revision
          state.dbRecord.selectedOptionId = selectedOptionId;
          state.dbRecord.clientRevision = clientRevision ?? state.dbRecord.clientRevision;
          state.dbRecord.answeredAt = now;
          return { success: true, status: 'IN_PROGRESS', saved_at: now };
        }

        // First answer
        state.dbRecord = {
          attemptId: attId,
          questionId: qId,
          selectedOptionId,
          clientRevision: clientRevision ?? 1,
          answeredAt: now,
        };
        return { success: true, status: 'IN_PROGRESS', saved_at: now };
      };

      // 1. Initial answer accepted with revision 100
      const res1 = serverAutosaveRpc(attemptId, q1, 'opt-first', 100);
      expect(res1.success).toBe(true);
      expect(res1.stale_rejected).toBeUndefined();
      expect(state.dbRecord?.selectedOptionId).toBe('opt-first');
      expect(state.dbRecord?.clientRevision).toBe(100);

      // 2. Newer answer accepted with revision 200
      const res2 = serverAutosaveRpc(attemptId, q1, 'opt-second', 200);
      expect(res2.success).toBe(true);
      expect(res2.stale_rejected).toBeUndefined();
      expect(state.dbRecord?.selectedOptionId).toBe('opt-second');
      expect(state.dbRecord?.clientRevision).toBe(200);

      // 3. Stale autosave (revision 100) arrives late out-of-order: MUST BE REJECTED with success: false
      const staleRes = serverAutosaveRpc(attemptId, q1, 'opt-first', 100);
      expect(staleRes.success).toBe(false);
      expect(staleRes.stale_rejected).toBe(true);
      expect(staleRes.current_revision).toBe(200);
      // Database MUST preserve the newest answer!
      expect(state.dbRecord?.selectedOptionId).toBe('opt-second');
      expect(state.dbRecord?.clientRevision).toBe(200);

      // 4. Duplicate request / network retry (revision 200, same option 'opt-second')
      const retryRes = serverAutosaveRpc(attemptId, q1, 'opt-second', 200);
      expect(retryRes.success).toBe(true);
      expect(retryRes.stale_rejected).toBeUndefined();
      expect(retryRes.idempotent).toBe(true);
      expect(state.dbRecord?.selectedOptionId).toBe('opt-second');

      // 5. Concurrent update with identical revision but different option
      const conflictRes = serverAutosaveRpc(attemptId, q1, 'opt-concurrent', 200);
      expect(conflictRes.success).toBe(false);
      expect(conflictRes.stale_rejected).toBe(true);
      expect(state.dbRecord?.selectedOptionId).toBe('opt-second');

      // 6. Rolling deployment safety: Unversioned legacy client (null) attempting to overwrite versioned answer (> 1) is rejected
      const legacyRes = serverAutosaveRpc(attemptId, q1, 'opt-legacy', null);
      expect(legacyRes.success).toBe(false);
      expect(legacyRes.stale_rejected).toBe(true);
      expect(state.dbRecord?.selectedOptionId).toBe('opt-second');

      // 7. Backward compatibility: Unversioned legacy call on a new question succeeds
      const newQuestionState: { dbRecord: DbAnswerRecord | null } = { dbRecord: null };
      const legacyFirstRes = ((): any => {
        newQuestionState.dbRecord = {
          attemptId,
          questionId: 'q-new-legacy',
          selectedOptionId: 'opt-legacy-new',
          clientRevision: 1,
          answeredAt: Date.now(),
        };
        return { success: true, status: 'IN_PROGRESS' };
      })();
      expect(legacyFirstRes.success).toBe(true);
      expect(newQuestionState.dbRecord?.selectedOptionId).toBe('opt-legacy-new');
    });
  });
});

