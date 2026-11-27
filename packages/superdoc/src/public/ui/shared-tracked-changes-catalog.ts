type InFlightCatalogRead = {
  generation: number;
  source: object;
  abortController: AbortController;
  promise: Promise<unknown>;
};

export type SharedUiTrackedChangesCatalogState = {
  refCount: number;
  generation: number;
  inFlightByWorker: Map<object, InFlightCatalogRead>;
  activeMutationTokens: Set<string>;
  countedCommitEvents: WeakSet<object>;
};

export const sharedUiTrackedChangesCatalogByHost = new WeakMap<object, SharedUiTrackedChangesCatalogState>();

export function acquireSharedUiTrackedChangesCatalog(host: object): SharedUiTrackedChangesCatalogState {
  let state = sharedUiTrackedChangesCatalogByHost.get(host);
  if (!state) {
    state = {
      refCount: 0,
      generation: 0,
      inFlightByWorker: new Map(),
      activeMutationTokens: new Set(),
      countedCommitEvents: new WeakSet(),
    };
    sharedUiTrackedChangesCatalogByHost.set(host, state);
  }
  state.refCount += 1;
  return state;
}

function deleteUnusedCatalog(host: object, state: SharedUiTrackedChangesCatalogState): void {
  if (
    state.refCount === 0 &&
    state.inFlightByWorker.size === 0 &&
    sharedUiTrackedChangesCatalogByHost.get(host) === state
  ) {
    sharedUiTrackedChangesCatalogByHost.delete(host);
  }
}

export function registerUiTrackedChangesCatalogRead(
  host: object,
  state: SharedUiTrackedChangesCatalogState,
  worker: object,
  read: InFlightCatalogRead,
): void {
  state.inFlightByWorker.set(worker, read);
  const clearRead = () => {
    if (state.inFlightByWorker.get(worker) !== read) return;
    state.inFlightByWorker.delete(worker);
    deleteUnusedCatalog(host, state);
  };
  void read.promise.then(clearRead, clearRead);
}

export function releaseSharedUiTrackedChangesCatalog(host: object, state: SharedUiTrackedChangesCatalogState): void {
  state.refCount = Math.max(0, state.refCount - 1);
  if (state.refCount > 0) return;
  state.activeMutationTokens.clear();
  state.generation += 1;
  for (const read of state.inFlightByWorker.values()) {
    read.abortController.abort('ui-controller-destroyed');
  }
  deleteUnusedCatalog(host, state);
}
