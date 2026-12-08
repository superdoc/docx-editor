const pendingReaders = new WeakMap<object, () => boolean>();

/**
 * Registers how SuperDoc's own Find surface learns that a search controller is
 * still waiting for its latest query. While it waits, the public snapshot
 * reports zero matches, the same as a finished search that found nothing.
 */
export function bindSearchPendingReader(search: object, isPending: () => boolean): void {
  pendingReaders.set(search, isPending);
}

export function searchIsPending(search: unknown): boolean {
  if (search === null || typeof search !== 'object') return false;
  return pendingReaders.get(search)?.() === true;
}
