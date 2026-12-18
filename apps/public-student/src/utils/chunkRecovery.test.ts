import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  CHUNK_RECOVERY_STORAGE_KEY,
  attemptChunkErrorRecovery,
  forceCleanReload,
  hasAttemptedChunkRecovery,
  isChunkLoadError,
  resetChunkRecoveryForTesting,
  scheduleChunkRecoveryHealthReset,
} from './chunkRecovery';

function createStorageMock(): Storage {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
    key: (index: number) => Object.keys(store)[index] ?? null,
    get length() {
      return Object.keys(store).length;
    },
  };
}

describe('chunkRecovery utility', () => {
  let mockSession: Storage;
  let reloadMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockSession = createStorageMock();
    reloadMock = vi.fn();

    (globalThis as any).window = {
      sessionStorage: mockSession,
      location: { pathname: '/assessments', reload: reloadMock },
      setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
      clearTimeout: (...args: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...args),
    };
    resetChunkRecoveryForTesting();
  });

  afterEach(() => {
    resetChunkRecoveryForTesting();
    delete (globalThis as any).window;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('detects dynamic import, ESM export mismatch, and React lazy errors', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/chunk.js'))).toBe(true);
    expect(
      isChunkLoadError(
        new SyntaxError("The requested module './assessmentService-PV7vg5Qx.js' does not provide an export named 't'")
      )
    ).toBe(true);
    expect(isChunkLoadError(new Error('Minified React error #306'))).toBe(true);
    expect(isChunkLoadError(new SyntaxError("Unexpected token '<'"))).toBe(true);
    expect(isChunkLoadError(new Error('Network timeout fetching RPC'))).toBe(false);
  });

  it('reloads once on first chunk error and blocks subsequent reloads to prevent infinite loops', async () => {
    expect(hasAttemptedChunkRecovery()).toBe(false);

    const first = await attemptChunkErrorRecovery('vite:preloadError', new Error('Failed to fetch'));
    expect(first).toBe(true);
    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(hasAttemptedChunkRecovery()).toBe(true);

    // Simulate a fresh JS runtime after reload (in-memory flags reset, sessionStorage persists)
    resetChunkRecoveryForTesting();

    const second = await attemptChunkErrorRecovery('safeLazy:AssessmentsDirectory', new SyntaxError("does not provide an export named 't'"));
    expect(second).toBe(false);
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed (does not reload) when sessionStorage is inaccessible', async () => {
    (globalThis as any).window.sessionStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => {},
    };

    const reloaded = await attemptChunkErrorRecovery('vite:preloadError');
    expect(reloaded).toBe(false);
    expect(reloadMock).not.toHaveBeenCalled();
  });

  it('forceCleanReload resets guard and reloads', async () => {
    await attemptChunkErrorRecovery('vite:preloadError');
    expect(hasAttemptedChunkRecovery()).toBe(true);

    resetChunkRecoveryForTesting();
    await forceCleanReload();

    expect(mockSession.getItem(CHUNK_RECOVERY_STORAGE_KEY)).toBeNull();
    expect(reloadMock).toHaveBeenCalledTimes(2);
  });

  it('clears recovery marker only after clean stability window when no chunk error occurred', () => {
    vi.useFakeTimers();
    mockSession.setItem(
      CHUNK_RECOVERY_STORAGE_KEY,
      JSON.stringify({ buildId: '123', path: '/assessments', attemptedAt: Date.now() })
    );

    const cancel = scheduleChunkRecoveryHealthReset();
    expect(hasAttemptedChunkRecovery()).toBe(true);

    vi.advanceTimersByTime(15001);
    expect(hasAttemptedChunkRecovery()).toBe(false);
    cancel();
  });
});
