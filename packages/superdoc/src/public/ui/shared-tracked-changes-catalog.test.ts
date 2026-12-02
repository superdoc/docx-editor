import { describe, expect, it } from 'vite-plus/test';
import {
  acquireSharedUiTrackedChangesCatalog,
  registerUiTrackedChangesCatalogRead,
  releaseSharedUiTrackedChangesCatalog,
} from './shared-tracked-changes-catalog.js';

describe('shared tracked-changes catalog', () => {
  it('gives every controller on one host the same transport', () => {
    const host = {};
    const first = acquireSharedUiTrackedChangesCatalog(host);
    const second = acquireSharedUiTrackedChangesCatalog(host);
    expect(second).toBe(first);
    releaseSharedUiTrackedChangesCatalog(host, second);
    expect(first.refCount).toBe(1);
    releaseSharedUiTrackedChangesCatalog(host, first);
    expect(acquireSharedUiTrackedChangesCatalog(host)).not.toBe(first);
  });

  it('keeps every aborted worker registered until it drains after the last controller leaves', async () => {
    const host = {};
    const state = acquireSharedUiTrackedChangesCatalog(host);
    const startRead = () => {
      const worker = {};
      const abortController = new AbortController();
      let finish!: () => void;
      const promise = new Promise<void>((resolve) => {
        finish = resolve;
      });
      registerUiTrackedChangesCatalogRead(host, state, worker, {
        generation: state.generation,
        source: {},
        abortController,
        promise,
      });
      return { worker, abortController, finish, promise };
    };
    const first = startRead();
    const second = startRead();

    releaseSharedUiTrackedChangesCatalog(host, state);
    expect(first.abortController.signal.aborted).toBe(true);
    expect(second.abortController.signal.aborted).toBe(true);

    first.finish();
    await first.promise;
    const replacement = acquireSharedUiTrackedChangesCatalog(host);
    expect(replacement).toBe(state);
    expect(replacement.inFlightByWorker.has(first.worker)).toBe(false);
    expect(replacement.inFlightByWorker.get(second.worker)?.promise).toBe(second.promise);
    releaseSharedUiTrackedChangesCatalog(host, replacement);

    second.finish();
    await second.promise;
    expect(acquireSharedUiTrackedChangesCatalog(host)).not.toBe(state);
  });
});
