/**
 * ============================================================================
 * KITS-EOS V3: Assessment Local Persistence & Autosave Buffer
 * ============================================================================
 * Provides durable local persistence for assessment answers via IndexedDB
 * with automatic, transparent fallback to localStorage and memory.
 *
 * Guarantees:
 *  1. Monotonic revision sequence per question prevents stale autosave
 *     responses from overwriting newer answers.
 *  2. Clear state distinction: LOCAL_PENDING vs SYNCED vs SYNC_ERROR.
 *  3. Resilient recovery on page refresh or network interruption.
 *  4. Stable client submission idempotency keys.
 *  5. Zero dependencies on external libraries; 100% native web standards.
 * ============================================================================
 */

export type AnswerSyncState =
  | 'LOCAL_ONLY'
  | 'SYNC_PENDING'
  | 'SYNCING'
  | 'SERVER_CONFIRMED'
  | 'SYNC_FAILED'
  | 'LOCAL_PENDING'
  | 'SYNCED'
  | 'SYNC_ERROR';

export interface LocalAnswerRecord {
  attemptId: string;
  questionId: string;
  selectedOptionId?: string | null;
  selectedOptionIds?: string[] | null;
  selectedBoolean?: boolean | null;
  textAnswer?: string | null;
  revision: number;
  status: AnswerSyncState;
  updatedAt: number;
  syncedAt?: number;
  lastError?: string;
}

const DB_NAME = 'kits_assessment_db';
const DB_VERSION = 1;
const STORE_NAME = 'attempt_answers';
const IDEMPOTENCY_PREFIX = 'kits_asm_sub_key_';

// In-memory fallback if IndexedDB and localStorage are unavailable
const memoryStore = new Map<string, LocalAnswerRecord>();
const memoryIdempotency = new Map<string, string>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function getStoreKey(attemptId: string, questionId: string): string {
  return `${attemptId}::${questionId}`;
}

/**
 * Open or initialize IndexedDB safely
 */
function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: ['attemptId', 'questionId'] });
          store.createIndex('attemptId', 'attemptId', { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        console.warn('[AssessmentStorage] IndexedDB open error, falling back to storage fallback');
        resolve(null);
      };
    } catch (e) {
      console.warn('[AssessmentStorage] IndexedDB unavailable:', e);
      resolve(null);
    }
  });

  return dbPromise;
}

// ----------------------------------------------------------------------------
// LocalStorage Fallback Helpers
// ----------------------------------------------------------------------------
function getLocalStorageKey(attemptId: string): string {
  return `kits_answers_${attemptId}`;
}

function readLocalStorage(attemptId: string): Record<string, LocalAnswerRecord> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(getLocalStorageKey(attemptId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalStorage(attemptId: string, data: Record<string, LocalAnswerRecord>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getLocalStorageKey(attemptId), JSON.stringify(data));
  } catch (e) {
    console.warn('[AssessmentStorage] localStorage write failed:', e);
  }
}

// ----------------------------------------------------------------------------
// Public Storage API
// ----------------------------------------------------------------------------

/**
 * Persists an answer record locally with an updated timestamp and status.
 */
export async function saveLocalAnswer(
  record: Omit<LocalAnswerRecord, 'updatedAt'>
): Promise<LocalAnswerRecord> {
  const key = getStoreKey(record.attemptId, record.questionId);
  const existingMem = memoryStore.get(key);
  if (existingMem && existingMem.revision > record.revision) {
    // Monotonic Revision Barrier: Do not overwrite newer answer with stale revision
    return existingMem;
  }

  const fullRecord: LocalAnswerRecord = {
    ...record,
    updatedAt: Date.now(),
  };

  memoryStore.set(key, fullRecord);

  // 1. Try IndexedDB
  const db = await openDatabase();
  if (db) {
    try {
      const written = await new Promise<LocalAnswerRecord>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get([record.attemptId, record.questionId]);
        getReq.onsuccess = () => {
          const existing: LocalAnswerRecord | undefined = getReq.result;
          if (existing && existing.revision > record.revision) {
            resolve(existing);
            return;
          }
          const putReq = store.put(fullRecord);
          putReq.onsuccess = () => resolve(fullRecord);
          putReq.onerror = () => reject(putReq.error);
        };
        getReq.onerror = () => reject(getReq.error);
      });
      return written;
    } catch (err) {
      console.warn('[AssessmentStorage] IDB put failed, writing to localStorage fallback:', err);
    }
  }

  // 2. Fallback to localStorage
  const current = readLocalStorage(record.attemptId);
  if (current[record.questionId] && current[record.questionId].revision > record.revision) {
    return current[record.questionId];
  }
  current[record.questionId] = fullRecord;
  writeLocalStorage(record.attemptId, current);

  return fullRecord;
}

/**
 * Retrieves all locally saved answers for an assessment attempt.
 */
export async function getLocalAnswers(attemptId: string): Promise<LocalAnswerRecord[]> {
  const db = await openDatabase();
  if (db) {
    try {
      const records = await new Promise<LocalAnswerRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const index = store.index('attemptId');
        const req = index.getAll(attemptId);
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      if (records.length > 0) return records;
    } catch (err) {
      console.warn('[AssessmentStorage] IDB getAll failed, trying localStorage:', err);
    }
  }

  // Fallback to localStorage
  const localMap = readLocalStorage(attemptId);
  const localArr = Object.values(localMap);
  if (localArr.length > 0) return localArr;

  // Fallback to memory
  const memArr: LocalAnswerRecord[] = [];
  for (const [k, v] of memoryStore.entries()) {
    if (k.startsWith(`${attemptId}::`)) {
      memArr.push(v);
    }
  }
  return memArr;
}

/**
 * Retrieves the local answer record for a specific question, if present.
 */
export async function getLocalAnswer(
  attemptId: string,
  questionId: string
): Promise<LocalAnswerRecord | null> {
  const key = getStoreKey(attemptId, questionId);
  const mem = memoryStore.get(key);
  if (mem) return mem;

  const db = await openDatabase();
  if (db) {
    try {
      const rec = await new Promise<LocalAnswerRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get([attemptId, questionId]);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      if (rec) return rec;
    } catch {
      // fallback
    }
  }

  const local = readLocalStorage(attemptId);
  return local[questionId] || null;
}

/**
 * Generates a strictly monotonic revision for a question answer.
 * Guarantees monotonicity across multiple tabs, page reloads, and device switches:
 *  - Takes the maximum of current wall-clock time and (highestKnownRevision + 1).
 *  - Even with rapid-fire clicks within the same millisecond or backward clock adjustments,
 *    each revision is strictly greater than all previous revisions.
 */
export async function getNextRevision(
  attemptId: string,
  questionId: string,
  seedRevision?: number | null
): Promise<number> {
  const existing = await getLocalAnswer(attemptId, questionId);
  const highestKnown = Math.max(
    existing?.revision || 0,
    seedRevision || 0
  );
  return Math.max(Date.now(), highestKnown + 1);
}

/**
 * Predicate to test if an answer record has been acknowledged by the server.
 */
export function isAnswerConfirmed(status: AnswerSyncState): boolean {
  return status === 'SERVER_CONFIRMED' || status === 'SYNCED';
}

/**
 * Predicate to test if an answer record is still unconfirmed or in-flight.
 */
export function isAnswerPending(status: AnswerSyncState): boolean {
  return !isAnswerConfirmed(status);
}

/**
 * Retrieves only pending or failed answers that require synchronization to the server.
 */
export async function getPendingAnswers(attemptId: string): Promise<LocalAnswerRecord[]> {
  const all = await getLocalAnswers(attemptId);
  return all.filter((a) => isAnswerPending(a.status));
}

/**
 * Marks an answer as successfully confirmed by the server, respecting the revision barrier.
 */
export async function markAnswerSynced(
  attemptId: string,
  questionId: string,
  revision: number,
  syncedAt = Date.now()
): Promise<void> {
  const key = getStoreKey(attemptId, questionId);
  const existingMem = memoryStore.get(key);
  if (existingMem && existingMem.revision > revision) {
    // A newer answer was already selected; do not overwrite with an older revision's synced status
    return;
  }

  const db = await openDatabase();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get([attemptId, questionId]);
        getReq.onsuccess = () => {
          const rec: LocalAnswerRecord | undefined = getReq.result;
          if (rec) {
            if (rec.revision <= revision) {
              rec.status = 'SYNCED';
              rec.syncedAt = syncedAt;
              rec.lastError = undefined;
              store.put(rec);
            }
          }
          resolve();
        };
        getReq.onerror = () => reject(getReq.error);
      });
      return;
    } catch (err) {
      console.warn('[AssessmentStorage] IDB markAnswerSynced failed:', err);
    }
  }

  // Fallback to localStorage
  const local = readLocalStorage(attemptId);
  if (local[questionId] && local[questionId].revision <= revision) {
    local[questionId].status = 'SYNCED';
    local[questionId].syncedAt = syncedAt;
    delete local[questionId].lastError;
    writeLocalStorage(attemptId, local);
  }

  if (existingMem && existingMem.revision <= revision) {
    existingMem.status = 'SYNCED';
    existingMem.syncedAt = syncedAt;
    existingMem.lastError = undefined;
  }
}

/**
 * Marks an answer as failed synchronization.
 */
export async function markAnswerSyncError(
  attemptId: string,
  questionId: string,
  revision: number,
  errorMessage: string
): Promise<void> {
  const key = getStoreKey(attemptId, questionId);
  const existingMem = memoryStore.get(key);
  if (existingMem && existingMem.revision > revision) {
    return;
  }

  const db = await openDatabase();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get([attemptId, questionId]);
        getReq.onsuccess = () => {
          const rec: LocalAnswerRecord | undefined = getReq.result;
          if (rec && rec.revision <= revision) {
            rec.status = 'SYNC_ERROR';
            rec.lastError = errorMessage;
            store.put(rec);
          }
          resolve();
        };
        getReq.onerror = () => reject(getReq.error);
      });
      return;
    } catch (err) {
      console.warn('[AssessmentStorage] IDB markAnswerSyncError failed:', err);
    }
  }

  const local = readLocalStorage(attemptId);
  if (local[questionId] && local[questionId].revision <= revision) {
    local[questionId].status = 'SYNC_ERROR';
    local[questionId].lastError = errorMessage;
    writeLocalStorage(attemptId, local);
  }

  if (existingMem && existingMem.revision <= revision) {
    existingMem.status = 'SYNC_ERROR';
    existingMem.lastError = errorMessage;
  }
}

/**
 * Clears local storage for an attempt once confirmed submitted on the server.
 */
export async function clearAttemptLocalAnswers(attemptId: string): Promise<void> {
  const db = await openDatabase();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const index = store.index('attemptId');
        const req = index.openKeyCursor(IDBKeyRange.only(attemptId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          } else {
            resolve();
          }
        };
        req.onerror = () => resolve();
      });
    } catch {
      // non-blocking
    }
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(getLocalStorageKey(attemptId));
    } catch {
      // non-blocking
    }
  }

  for (const k of Array.from(memoryStore.keys())) {
    if (k.startsWith(`${attemptId}::`)) {
      memoryStore.delete(k);
    }
  }
}

// ----------------------------------------------------------------------------
// Idempotency Key Management
// ----------------------------------------------------------------------------

/**
 * Retrieves or generates a stable client submission idempotency key per attempt.
 */
export function getOrCreateSubmissionIdempotencyKey(attemptId: string): string {
  const storageKey = `${IDEMPOTENCY_PREFIX}${attemptId}`;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const existing = window.sessionStorage.getItem(storageKey);
      if (existing) return existing;
      const newKey = crypto.randomUUID ? crypto.randomUUID() : `idemp_${Date.now()}_${Math.random()}`;
      window.sessionStorage.setItem(storageKey, newKey);
      return newKey;
    } catch {
      // fallback to memory
    }
  }

  let mem = memoryIdempotency.get(attemptId);
  if (!mem) {
    mem = crypto.randomUUID ? crypto.randomUUID() : `idemp_${Date.now()}_${Math.random()}`;
    memoryIdempotency.set(attemptId, mem);
  }
  return mem;
}

export function clearSubmissionIdempotencyKey(attemptId: string): void {
  const storageKey = `${IDEMPOTENCY_PREFIX}${attemptId}`;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // silent
    }
  }
  memoryIdempotency.delete(attemptId);
}

export function resetStorageDriverForTesting(): void {
  dbPromise = null;
  memoryStore.clear();
  memoryIdempotency.clear();
}
