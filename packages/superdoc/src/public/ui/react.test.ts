import { describe, it, expect, expectTypeOf } from 'vite-plus/test';

import { toSliceSource, useSuperDocSlice } from './react.js';
import type { BorrowedSuperDocUI, Subscribable } from './types.js';

function makeRawSubscribable<T>(initial: T): Subscribable<T> & { set(next: T): void } {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (next) => {
      value = next;
      for (const listener of [...listeners]) listener(value);
    },
  };
}

describe('superdoc/ui/react — useSuperDocSlice source normalization', () => {
  it('passes a snapshot source (getSnapshot + observe) through unchanged', () => {
    const handle = {
      getSnapshot: () => 'snap',
      observe: () => () => {},
    };
    expect(toSliceSource(handle)).toBe(handle);
  });

  it('adapts a raw Subscribable (get + subscribe) and updates on change', () => {
    const raw = makeRawSubscribable('a');
    const adapted = toSliceSource(raw);

    expect(adapted.getSnapshot()).toBe('a');

    const seen: string[] = [];
    const unsubscribe = adapted.observe((value) => seen.push(value));
    expect(seen).toEqual(['a']);

    raw.set('b');
    expect(seen).toEqual(['a', 'b']);

    unsubscribe();
    raw.set('c');
    expect(seen).toEqual(['a', 'b']);
  });

  it('subscribes before the immediate emit so a synchronous change is not missed', () => {
    const raw = makeRawSubscribable(0);
    const adapted = toSliceSource(raw);

    const seen: number[] = [];
    let triggered = false;
    adapted.observe((value) => {
      seen.push(value);
      if (!triggered) {
        triggered = true;
        raw.set(1);
      }
    });

    expect(seen).toEqual([0, 1]);
  });

  it('accepts a raw Subscribable pick as a SliceSource (type-level)', () => {
    expectTypeOf(useSuperDocSlice).toBeCallableWith(
      (ui: BorrowedSuperDocUI) => ui.select((s) => s.document.mode),
      null,
    );
  });
});
