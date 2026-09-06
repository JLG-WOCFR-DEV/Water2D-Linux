import { describe, expect, it, vi } from 'vitest';
import { ResourceScope } from '../src/resourceScope';

describe('GPU resource ownership', () => {
  it('releases resources before their device, once, including after a destructor throws', () => {
    const order: string[] = [], scope = new ResourceScope();
    scope.own({ destroy() { order.push('device'); } });
    scope.own({ destroy() { order.push('renderer'); throw new Error('already lost'); } });
    scope.dispose(); scope.dispose();
    expect(order).toEqual(['renderer', 'device']);
  });
  it('destroys a resource that arrives after cancellation', () => {
    const scope = new ResourceScope(), destroy = vi.fn();
    scope.dispose();
    expect(() => scope.own({ destroy })).toThrow(/annulé/);
    expect(destroy).toHaveBeenCalledOnce();
  });
  it('does not destroy an owner that has been replaced and released', () => {
    const scope = new ResourceScope(), old = { destroy: vi.fn() }, next = { destroy: vi.fn() };
    scope.own(old); scope.release(old); scope.own(next); scope.dispose();
    expect(old.destroy).not.toHaveBeenCalled();
    expect(next.destroy).toHaveBeenCalledOnce();
  });
});
