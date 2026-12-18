import { describe, it, expect } from 'vitest';
import { safeLazy } from './safeLazy';

describe('Admin safeLazy utility (Vite HMR & chunk import resilience)', () => {
  it('resolves successfully when module has named export', async () => {
    const DummyComponent = () => 'NamedComponent';
    const loader = () => Promise.resolve({ MyNamedComponent: DummyComponent });

    const LazyComp = safeLazy(loader, 'MyNamedComponent');
    expect(LazyComp).toBeDefined();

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

  it('re-attempts dynamic import when transient error occurs and succeeds on second attempt', async () => {
    let callCount = 0;
    const DummyComponent = () => 'RecoveredComponent';
    const loader = () => {
      callCount++;
      if (callCount === 1) {
        return Promise.reject(new Error('Failed to fetch dynamically imported module: 504 Gateway Timeout'));
      }
      return Promise.resolve({ default: DummyComponent });
    };

    const LazyComp = safeLazy(loader);
    const resolved = await (LazyComp as any)._payload._result();
    expect(callCount).toBe(2);
    expect(resolved.default).toBe(DummyComponent);
  });

  it('returns a safe fallback component instead of crashing when module fails permanently', async () => {
    const loader = () => Promise.reject(new Error('Failed to fetch dynamically imported module'));

    const LazyComp = safeLazy(loader);
    const resolved = await (LazyComp as any)._payload._result();

    expect(resolved.default).toBeDefined();
    expect(typeof resolved.default).toBe('function');
  });
});
