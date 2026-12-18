/**
 * Controlled chunk-load & dynamic-import recovery utilities for KITS-EOS Student Portal.
 *
 * Prevents infinite reload loops across stale-deployment transitions by:
 * 1. Recording at most one automatic recovery attempt per failure cycle in sessionStorage
 *    (fail-closed when sessionStorage is unavailable).
 * 2. Clearing outdated Service Worker CacheStorage entries and triggering SW update checks
 *    before the single automatic reload so fresh index.html and hashed chunks are fetched.
 * 3. Allowing the recovery marker to reset only after the application runs cleanly without
 *    chunk errors for a stability window, or when the user manually clicks "Clear Cache & Retry".
 */

export const CHUNK_RECOVERY_STORAGE_KEY = 'kits_student_chunk_recovery_v1';
export const CHUNK_STABILITY_CLEAR_MS = 15000;

export interface ChunkRecoveryRecord {
  buildId: string;
  path: string;
  attemptedAt: number;
}

let inFlightRecovery = false;
let chunkErrorSeenInCurrentPage = false;

function getCurrentBuildId(): string {
  try {
    if (typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__) {
      return String(__APP_BUILD_ID__);
    }
  } catch {
    // Fallback for test or non-Vite environments
  }
  return 'unknown';
}

/**
 * Identifies dynamic import, stale asset, CSS preload, ESM export mismatch,
 * and React lazy component type errors caused by deployment skew or corrupted chunks.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;

  const errObj = error as { name?: unknown; message?: unknown };
  const name = typeof errObj?.name === 'string' ? errObj.name : '';
  const msg = error instanceof Error ? error.message : String(errObj?.message ?? error);
  const lower = msg.toLowerCase();

  if (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('failed to load module script') ||
    lower.includes('does not provide an export named') ||
    lower.includes('chunkloaderror') ||
    lower.includes('loading chunk') ||
    lower.includes('loading css chunk') ||
    lower.includes('unable to preload css for') ||
    lower.includes('minified react error #306') ||
    lower.includes('lazy element type must resolve to a class or function')
  ) {
    return true;
  }

  // HTML SPA rewrite returned instead of a JS module causes SyntaxError on '<'
  if (
    (name === 'SyntaxError' || error instanceof SyntaxError) &&
    (lower.includes('unexpected token') || lower.includes('export') || lower.includes('import'))
  ) {
    return true;
  }

  return false;
}

/**
 * Returns true if automatic recovery has already been attempted for the current failure cycle,
 * or if sessionStorage cannot be written/read (fail-closed to prevent infinite reload loops).
 */
export function hasAttemptedChunkRecovery(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RECOVERY_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<ChunkRecoveryRecord>;
    return typeof parsed?.attemptedAt === 'number';
  } catch {
    // Fail-closed: if storage is blocked, never auto-reload blindly
    return true;
  }
}

/**
 * Clears outdated KITS-EOS CacheStorage entries and asks any registered Service Worker
 * to check for an updated deployment, bounded by a short timeout so reload never stalls.
 */
export async function invalidateCachesAndUpdateServiceWorker(): Promise<void> {
  if (typeof window === 'undefined') return;

  const work = async () => {
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith('kits-eos'))
            .map((k) => window.caches.delete(k))
        );
      }
    } catch {
      // Non-fatal if CacheStorage is unavailable
    }

    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.active) {
          reg.active.postMessage({ type: 'CLEAR_CACHES' });
        }
        await reg?.update().catch(() => {});
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    } catch {
      // Non-fatal if SW API fails
    }
  };

  await Promise.race([
    work(),
    new Promise<void>((resolve) => setTimeout(resolve, 450)),
  ]);
}

/**
 * Attempts a single controlled reload after invalidating stale Service Worker caches.
 * Returns true if a reload was initiated, false if recovery was already attempted
 * (preventing infinite reload loops so callers render a useful fallback error UI).
 */
export async function attemptChunkErrorRecovery(source: string, error?: unknown): Promise<boolean> {
  chunkErrorSeenInCurrentPage = true;

  if (typeof window === 'undefined') return false;
  if (inFlightRecovery) return false;
  if (hasAttemptedChunkRecovery()) {
    return false;
  }

  inFlightRecovery = true;
  const record: ChunkRecoveryRecord = {
    buildId: getCurrentBuildId(),
    path: window.location.pathname,
    attemptedAt: Date.now(),
  };

  try {
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, JSON.stringify(record));
  } catch {
    inFlightRecovery = false;
    return false;
  }

  console.warn(`[ChunkRecovery] Performing controlled single reload from ${source}.`, error);
  await invalidateCachesAndUpdateServiceWorker();
  window.location.reload();
  return true;
}

/**
 * Manual recovery action triggered by the user from the fallback error UI.
 * Resets the recovery guard, clears SW caches, and reloads cleanly.
 */
export async function forceCleanReload(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CHUNK_RECOVERY_STORAGE_KEY);
  } catch {
    // silent
  }
  await invalidateCachesAndUpdateServiceWorker();
  window.location.reload();
}

/**
 * Clears any previous recovery marker only after the app remains error-free
 * for the stability window, enabling future deployment recoveries without loops.
 */
export function scheduleChunkRecoveryHealthReset(): () => void {
  if (typeof window === 'undefined') return () => {};

  const timer = window.setTimeout(() => {
    if (chunkErrorSeenInCurrentPage) return;
    try {
      window.sessionStorage.removeItem(CHUNK_RECOVERY_STORAGE_KEY);
    } catch {
      // silent
    }
  }, CHUNK_STABILITY_CLEAR_MS);

  return () => window.clearTimeout(timer);
}

export function resetChunkRecoveryForTesting(): void {
  inFlightRecovery = false;
  chunkErrorSeenInCurrentPage = false;
}
