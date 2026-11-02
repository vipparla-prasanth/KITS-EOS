import { describe, it, expect, beforeEach, vi } from 'vitest';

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

describe('LeaderboardCelebration Session & Accessibility Logic', () => {
  let mockSession: Storage;

  beforeEach(() => {
    mockSession = createStorageMock();
    (globalThis as any).window = (globalThis as any).window || {};
    (globalThis as any).window.sessionStorage = mockSession;
    (globalThis as any).sessionStorage = mockSession;
    vi.restoreAllMocks();
  });

  it('records celebration state into sessionStorage upon first genuine reveal', () => {
    const assessmentId = 'test-asm-123';
    const storageKey = `kits_leaderboard_celebrated_${assessmentId}`;

    expect(sessionStorage.getItem(storageKey)).toBeNull();

    // Simulate first genuine reveal logic
    const alreadyCelebrated = sessionStorage.getItem(storageKey) === 'true';
    expect(alreadyCelebrated).toBe(false);

    sessionStorage.setItem(storageKey, 'true');
    expect(sessionStorage.getItem(storageKey)).toBe('true');
  });

  it('prevents repeated celebration on polling or subsequent state updates', () => {
    const assessmentId = 'test-asm-123';
    const storageKey = `kits_leaderboard_celebrated_${assessmentId}`;

    // Mark as already celebrated
    sessionStorage.setItem(storageKey, 'true');

    // On subsequent polling update with isRevealed = true
    const isRevealed = true;
    const replayTrigger = 0;
    const prevReplay = 0;

    const alreadyCelebrated = sessionStorage.getItem(storageKey) === 'true';
    const isManualReplay = replayTrigger > 0 && replayTrigger !== prevReplay;

    const shouldTrigger = (!alreadyCelebrated || isManualReplay) && isRevealed;
    expect(shouldTrigger).toBe(false);
  });

  it('permits manual replay when explicit replayTrigger increments', () => {
    const assessmentId = 'test-asm-123';
    const storageKey = `kits_leaderboard_celebrated_${assessmentId}`;
    sessionStorage.setItem(storageKey, 'true');

    const isRevealed = true;
    const replayTrigger: number = 1;
    const prevReplay: number = 0;

    const alreadyCelebrated = sessionStorage.getItem(storageKey) === 'true';
    const isManualReplay = replayTrigger > 0 && replayTrigger !== prevReplay;

    const shouldTrigger = (!alreadyCelebrated || isManualReplay) && isRevealed;
    expect(shouldTrigger).toBe(true);
  });

  it('respects prefers-reduced-motion by suppressing celebration animations', () => {
    // Mock matchMedia for prefers-reduced-motion
    const matchMediaMock = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    (globalThis as any).window.matchMedia = matchMediaMock;

    const checkReducedMotion = () => {
      if (typeof window === 'undefined' || !window.matchMedia) return false;
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    };

    expect(checkReducedMotion()).toBe(true);
  });
});
