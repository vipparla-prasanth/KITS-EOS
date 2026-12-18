import { describe, it, expect } from 'vitest';
import { safeLazy } from './safeLazy';

describe('safeLazy utility (React Error #306 prevention)', () => {
  it('resolves successfully when module has named export', async () => {
    const DummyComponent = () => 'NamedComponent';
    const loader = () => Promise.resolve({ MyNamedComponent: DummyComponent });

    const LazyComp = safeLazy(loader, 'MyNamedComponent');
    expect(LazyComp).toBeDefined();

    // Verify the inner loader function returns { default: DummyComponent }
    const resolved = await (LazyComp as any)._payload._result();
    expect(resolved.default).toBe(DummyComponent);
  });

  it('resolves successfully when module has default export', async () => {
    const DummyComponent = () => 'DefaultComponent';
    const loader = () => Promise.resolve({ default: DummyComponent });

    const LazyComp = safeLazy(loader);
    expect(LazyComp).toBeDefined();

    const resolved = await (LazyComp as any)._payload._result();
    expect(resolved.default).toBe(DummyComponent);
  });

  it('resolves default export even if named export parameter is not matched', async () => {
    const DefaultComp = () => 'FallbackDefault';
    const loader = () => Promise.resolve({ default: DefaultComp });

    const LazyComp = safeLazy(loader, 'NonExistentNamed');
    const resolved = await (LazyComp as any)._payload._result();
    expect(resolved.default).toBe(DefaultComp);
  });

  it('returns a safe fallback component instead of undefined when module resolves to empty object (preventing React #306)', async () => {
    const loader = () => Promise.resolve({});

    const LazyComp = safeLazy(loader, 'MissingComponent');
    const resolved = await (LazyComp as any)._payload._result();

    // React Error #306 is caused by resolved.default === undefined
    expect(resolved.default).toBeDefined();
    expect(typeof resolved.default).toBe('function');
  });

  it('returns a safe fallback component instead of undefined when module resolves to null', async () => {
    const loader = () => Promise.resolve(null);

    const LazyComp = safeLazy(loader);
    const resolved = await (LazyComp as any)._payload._result();

    expect(resolved.default).toBeDefined();
    expect(typeof resolved.default).toBe('function');
  });

  it('returns a safe fallback component when dynamic import rejects (network / chunk error)', async () => {
    const loader = () => Promise.reject(new Error('Failed to fetch dynamically imported module /chunk.js'));

    const LazyComp = safeLazy(loader, 'ChunkErrorComponent');
    const resolved = await (LazyComp as any)._payload._result();

    expect(resolved.default).toBeDefined();
    expect(typeof resolved.default).toBe('function');
  });

  it('does not pick unrelated helper exports when explicit namedExport is missing', async () => {
    const HelperFn = () => 'helper';
    const loader = () => Promise.resolve({ HelperFn });

    const LazyComp = safeLazy(loader, 'CookieConsentBanner');
    const resolved = await (LazyComp as any)._payload._result();

    expect(typeof resolved.default).toBe('function');
    expect(resolved.default()).toBeNull();
  });

  it('returns null-rendering fallback when silentFallback is true and import rejects', async () => {
    const loader = () => Promise.reject(new SyntaxError("does not provide an export named 't'"));

    const LazyComp = safeLazy(loader, 'KeosAssistant', { silentFallback: true });
    const resolved = await (LazyComp as any)._payload._result();

    expect(typeof resolved.default).toBe('function');
    expect(resolved.default()).toBeNull();
  });
});
