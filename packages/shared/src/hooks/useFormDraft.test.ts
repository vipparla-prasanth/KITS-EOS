import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// 1. Setup global window and localStorage before imports
let store: Record<string, string> = {};
const mockLocalStorage = {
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
};

(globalThis as any).window = {
  localStorage: mockLocalStorage,
};
(globalThis as any).localStorage = mockLocalStorage;

// 2. Mock React hooks for pure Node environment testing
let hookIdx = 0;
let hooks: any[] = [];
let pendingEffects: any[] = [];

vi.mock('react', () => {
  return {
    useState: (init: any) => {
      const idx = hookIdx++;
      if (hooks[idx] === undefined) {
        hooks[idx] = typeof init === 'function' ? init() : init;
      }
      const setState = (val: any) => {
        hooks[idx] = typeof val === 'function' ? val(hooks[idx]) : val;
      };
      return [hooks[idx], setState];
    },
    useRef: (init: any) => {
      const idx = hookIdx++;
      if (!hooks[idx]) {
        hooks[idx] = { current: init };
      }
      return hooks[idx];
    },
    useCallback: (fn: any, deps: any[]) => {
      const idx = hookIdx++;
      const prev = hooks[idx];
      const changed = !prev || !deps || deps.some((d: any, i: number) => d !== prev.deps[i]);
      if (changed) {
        hooks[idx] = { fn, deps };
      }
      return hooks[idx].fn;
    },
    useEffect: (effect: any, deps: any[]) => {
      const idx = hookIdx++;
      const prev = hooks[idx];
      const changed = !prev || !deps || deps.some((d: any, i: number) => d !== prev.deps[i]);
      hooks[idx] = { effect, deps, cleanup: prev?.cleanup };
      if (changed) {
        pendingEffects.push({ effect, idx, prevCleanup: prev?.cleanup });
      }
    },
  };
});

// 3. Mock remote formDrafts network calls
vi.mock('../utils/formDrafts', () => ({
  getUserDrafts: vi.fn().mockResolvedValue([]),
  saveUserDraft: vi.fn().mockImplementation(async (params) => ({
    success: true,
    draft_id: params.draftId || 'remote-draft-123',
    version: (params.expectedVersion || 1) + 1,
    updated_at: new Date().toISOString(),
  })),
  deleteUserDraft: vi.fn().mockResolvedValue(true),
  getCoordinatorDrafts: vi.fn().mockResolvedValue([]),
  saveCoordinatorDraft: vi.fn().mockResolvedValue({ success: true }),
  deleteCoordinatorDraft: vi.fn().mockResolvedValue(true),
  getDraftSyncChannel: vi.fn().mockReturnValue(null),
}));

// Import hook after mocks are wired
import { useFormDraft } from './useFormDraft';

function renderHook<T>(hookFn: () => T): { result: T; flushEffects: () => Promise<void> } {
  hookIdx = 0;
  pendingEffects = [];
  const result = hookFn();

  const flushEffects = async () => {
    const effectsToRun = [...pendingEffects];
    pendingEffects = [];
    for (const eff of effectsToRun) {
      if (eff.prevCleanup) eff.prevCleanup();
      const cleanup = eff.effect();
      if (cleanup instanceof Promise) {
        const resolved = await cleanup;
        if (typeof resolved === 'function') hooks[eff.idx].cleanup = resolved;
      } else if (typeof cleanup === 'function') {
        hooks[eff.idx].cleanup = cleanup;
      }
    }
  };

  return { result, flushEffects };
}

function resetHookState() {
  hookIdx = 0;
  hooks = [];
  pendingEffects = [];
  store = {};
}

describe('Admin Main Event Draft Recovery & Modal Loop Prevention Suite (useFormDraft.ts)', () => {
  beforeEach(() => {
    resetHookState();
  });

  afterEach(() => {
    resetHookState();
    vi.clearAllMocks();
  });

  // Acceptance Test 1 & 2: Continuous typing does NOT interrupt with modal loop, and autosave continues
  it('prevents recovery modal from repeatedly interrupting typing as dynamic title changes', async () => {
    let currentTitle = 'Main Event Draft';

    // 1. Initial mount
    let { result, flushEffects } = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: currentTitle,
        enabled: true,
      })
    );
    await flushEffects();

    // Must be false on initial mount of blank form
    expect(result.hasExistingDraft).toBe(false);

    // 2. Simulate user typing continuous keystrokes for 30+ seconds ("B", "BA", "BAN", ..., "BANNER TEST 01")
    const keystrokes = [
      'B', 'BA', 'BAN', 'BANN', 'BANNE', 'BANNER', 'BANNER ',
      'BANNER T', 'BANNER TE', 'BANNER TES', 'BANNER TEST',
      'BANNER TEST ', 'BANNER TEST 0', 'BANNER TEST 01'
    ];

    for (const text of keystrokes) {
      currentTitle = `Event: ${text}`;

      // Re-render hook with new state and changed dynamic title
      const reRender = renderHook(() =>
        useFormDraft({
          draftType: 'ADMIN_EVENT_CREATE',
          entityId: null,
          title: currentTitle,
          enabled: true,
        })
      );
      result = reRender.result;
      await reRender.flushEffects();

      // Trigger autosave with new text
      result.triggerAutosave({ name: text }, 1);

      // The modal MUST REMAIN FALSE throughout typing! Never interrupt the user
      expect(result.hasExistingDraft).toBe(false);
    }

    // 3. Confirm that autosave continues to update the draft in storage
    const storageKey = 'kits_eos_local_draft_ADMIN_EVENT_CREATE_root';
    const rawStored = mockLocalStorage.getItem(storageKey);
    expect(rawStored).not.toBeNull();
    const stored = JSON.parse(rawStored!);
    expect(stored.payload.name).toBe('BANNER TEST 01');
    expect(stored.title).toBe('Event: BANNER TEST 01');
    expect(result.hasExistingDraft).toBe(false);
  });

  // Acceptance Test 3: Refreshing the page with an existing draft prompts ONCE
  it('detects a genuine pre-existing draft on initial page refresh exactly once', async () => {
    // Pre-seed an existing draft in localStorage from a previous session
    const storageKey = 'kits_eos_local_draft_ADMIN_EVENT_CREATE_root';
    mockLocalStorage.setItem(
      storageKey,
      JSON.stringify({
        payload: { name: 'SAVED PREVIOUS DRAFT', description: 'Desc 1' },
        step: 1,
        title: 'Event: SAVED PREVIOUS DRAFT',
        updated_at: new Date(Date.now() - 3600000).toISOString(),
        draft_id: 'draft-999',
        version: 1,
      })
    );

    const { flushEffects } = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    await flushEffects();

    // Re-render after draft lookup state update
    const reRender = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );

    expect(reRender.result.hasExistingDraft).toBe(true);
    expect(reRender.result.draft).not.toBeNull();
    expect(reRender.result.draft?.payload?.name).toBe('SAVED PREVIOUS DRAFT');
  });

  // Acceptance Test 4: Select Resume Draft restores saved values and modal stays permanently closed
  it('resumes draft, restores values, and permanently closes modal for the session', async () => {
    const storageKey = 'kits_eos_local_draft_ADMIN_EVENT_CREATE_root';
    mockLocalStorage.setItem(
      storageKey,
      JSON.stringify({
        payload: { name: 'RESUMABLE EVENT', description: 'Restored Desc' },
        step: 1,
        title: 'Event: RESUMABLE EVENT',
        updated_at: new Date(Date.now() - 60000).toISOString(),
        draft_id: 'draft-resumable',
        version: 1,
      })
    );

    const first = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    await first.flushEffects();

    const second = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    expect(second.result.hasExistingDraft).toBe(true);

    // User chooses to Resume Draft
    const resumed = second.result.resumeDraft();
    expect(resumed?.payload?.name).toBe('RESUMABLE EVENT');

    // Re-render after state update
    const third = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Event: RESUMABLE EVENT',
        enabled: true,
      })
    );
    expect(third.result.hasExistingDraft).toBe(false);

    // User continues typing: modal must NEVER reopen
    third.result.triggerAutosave({ name: 'RESUMABLE EVENT EDITED' }, 1);
    const fourth = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Event: RESUMABLE EVENT EDITED',
        enabled: true,
      })
    );
    await fourth.flushEffects();
    expect(fourth.result.hasExistingDraft).toBe(false);
  });

  // Acceptance Test 5: Select Start New initializes blank form without repeated prompt
  it('handles Start New by clearing local draft and preventing repeated prompts', async () => {
    const storageKey = 'kits_eos_local_draft_ADMIN_EVENT_CREATE_root';
    mockLocalStorage.setItem(
      storageKey,
      JSON.stringify({
        payload: { name: 'REJECTED DRAFT' },
        step: 1,
        title: 'Event: REJECTED DRAFT',
        updated_at: new Date(Date.now() - 60000).toISOString(),
        draft_id: 'draft-rejected',
        version: 1,
      })
    );

    const first = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    await first.flushEffects();

    const second = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    expect(second.result.hasExistingDraft).toBe(true);

    // User selects Start New
    second.result.startNew();

    const third = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    expect(third.result.hasExistingDraft).toBe(false);
    expect(third.result.draft).toBeNull();
    expect(mockLocalStorage.getItem(storageKey)).toBeNull();

    // User starts typing fresh: prompt must not reappear
    third.result.triggerAutosave({ name: 'BRAND NEW FRESH EVENT' }, 1);
    const fourth = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Event: BRAND NEW FRESH EVENT',
        enabled: true,
      })
    );
    await fourth.flushEffects();
    expect(fourth.result.hasExistingDraft).toBe(false);

    const newStored = JSON.parse(mockLocalStorage.getItem(storageKey)!);
    expect(newStored.payload.name).toBe('BRAND NEW FRESH EVENT');
  });

  // Acceptance Test 6: Select Delete Draft deletes draft and keeps modal closed
  it('deletes draft and clears state without reopening prompt', async () => {
    const storageKey = 'kits_eos_local_draft_ADMIN_EVENT_CREATE_root';
    mockLocalStorage.setItem(
      storageKey,
      JSON.stringify({
        payload: { name: 'DRAFT TO DELETE' },
        step: 1,
        title: 'Event: DRAFT TO DELETE',
        updated_at: new Date(Date.now() - 60000).toISOString(),
        draft_id: 'draft-to-delete',
        version: 1,
      })
    );

    const first = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    await first.flushEffects();

    const second = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    expect(second.result.hasExistingDraft).toBe(true);

    // User selects Delete Draft
    await second.result.discardDraft();

    const third = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: null,
        title: 'Main Event Draft',
        enabled: true,
      })
    );
    expect(third.result.hasExistingDraft).toBe(false);
    expect(third.result.draft).toBeNull();
    expect(mockLocalStorage.getItem(storageKey)).toBeNull();
  });

  // Acceptance Test 7: Navigate away and return to another entity works correctly
  it('resets check state when navigating to another entityId cleanly', async () => {
    let currentEntity: string | null = 'entity-1';
    const first = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: currentEntity,
        title: 'Event 1',
        enabled: true,
      })
    );
    await first.flushEffects();
    expect(first.result.hasExistingDraft).toBe(false);

    // Pre-populate draft for Entity 2
    const entity2StorageKey = 'kits_eos_local_draft_ADMIN_EVENT_CREATE_entity-2';
    mockLocalStorage.setItem(
      entity2StorageKey,
      JSON.stringify({
        payload: { name: 'ENTITY 2 DRAFT' },
        step: 1,
        title: 'Event 2 Draft',
        updated_at: new Date().toISOString(),
        draft_id: 'e2-draft',
        version: 1,
      })
    );

    // Navigate to Entity 2
    currentEntity = 'entity-2';
    const second = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: currentEntity,
        title: 'Event 2',
        enabled: true,
      })
    );
    await second.flushEffects();

    const third = renderHook(() =>
      useFormDraft({
        draftType: 'ADMIN_EVENT_CREATE',
        entityId: currentEntity,
        title: 'Event 2',
        enabled: true,
      })
    );

    // Discovers Entity 2 draft
    expect(third.result.hasExistingDraft).toBe(true);
    expect(third.result.draft?.payload?.name).toBe('ENTITY 2 DRAFT');
  });
});
