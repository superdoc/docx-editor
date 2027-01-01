import { describe, expect, it, vi } from 'vite-plus/test';

import { createReplaceContinuation } from './replace-continuation.js';

function createSession(label: string) {
  return { label, getSnapshot: vi.fn(() => ({ from: label })) };
}

describe('createReplaceContinuation', () => {
  it('publishes the snapshot when the session is still the live one', () => {
    const session = createSession('first');
    const applySlice = vi.fn();
    const onSettled = vi.fn();

    createReplaceContinuation(session, {
      getCurrentSession: () => session,
      applySlice,
      onSettled,
    })();

    expect(applySlice).toHaveBeenCalledWith({ from: 'first' });
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('skips the write when the active editor changed under it', () => {
    const issued = createSession('first');
    const live = createSession('second');
    const applySlice = vi.fn();
    const onSettled = vi.fn();

    createReplaceContinuation(issued, {
      getCurrentSession: () => live,
      applySlice,
      onSettled,
    })();

    expect(applySlice).not.toHaveBeenCalled();
    expect(issued.getSnapshot).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('skips the write after teardown nulled the session', () => {
    const issued = createSession('first');
    const applySlice = vi.fn();
    const onSettled = vi.fn();

    createReplaceContinuation(issued, {
      getCurrentSession: () => null,
      applySlice,
      onSettled,
    })();

    expect(applySlice).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('settles even when reading the snapshot throws', () => {
    const session = {
      label: 'first',
      getSnapshot: () => {
        throw new Error('host gone');
      },
    };
    const onSettled = vi.fn();

    const settle = createReplaceContinuation(session, {
      getCurrentSession: () => session,
      applySlice: vi.fn(),
      onSettled,
    });

    expect(() => settle()).not.toThrow();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('settles even when publishing the snapshot throws', () => {
    const session = createSession('first');
    const onSettled = vi.fn();

    const settle = createReplaceContinuation(session, {
      getCurrentSession: () => session,
      applySlice: () => {
        throw new Error('panel gone');
      },
      onSettled,
    });

    expect(() => settle()).not.toThrow();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });
});
