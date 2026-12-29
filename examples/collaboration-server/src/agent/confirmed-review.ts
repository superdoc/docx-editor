export interface ReviewDocument {
  trackChanges: {
    decide(input: { decision: 'accept' | 'reject'; target: { kind: 'all' } }): Promise<unknown>;
    list(input: { in: 'all'; offset: number; limit: number }): Promise<{ items: { id: string }[] }>;
  };
  collaboration: { waitForServerReceipt(options: { timeoutMs: number }): Promise<unknown> };
  close(options: { discard: true }): Promise<unknown>;
}

export async function decideAllWithReceipt<T extends ReviewDocument>(document: T, options: {
  decision: 'accept' | 'reject';
  timeoutMs: number;
  isRefusal(error: unknown): boolean;
  isSessionReleased(error: unknown): boolean;
  rejoin(): Promise<T>;
}) {
  try {
    const localResult = await document.trackChanges.decide({ decision: options.decision, target: { kind: 'all' } });
    if (localResult && typeof localResult === 'object' && 'success' in localResult && localResult.success === false) {
      return { status: 'incomplete' as const, document, localResult, pending: await pendingSuggestions(document) };
    }
    await document.collaboration.waitForServerReceipt({ timeoutMs: options.timeoutMs });
    return { status: 'received' as const, document, localResult };
  } catch (error) {
    if (!options.isRefusal(error)) return { status: 'unconfirmed' as const, document, error };
    let closeError: unknown;
    try {
      await document.close({ discard: true });
    } catch (error) {
      if (!options.isSessionReleased(error)) throw error;
      closeError = error;
    }
    const fresh = await options.rejoin();
    return { status: 'incomplete' as const, document: fresh, pending: await pendingSuggestions(fresh), error, ...(closeError ? { closeError } : {}) };
  }
}

async function pendingSuggestions(document: ReviewDocument) {
  const pending: { id: string }[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = await document.trackChanges.list({ in: 'all', offset, limit: 100 });
    pending.push(...page.items);
    if (page.items.length < 100) return pending;
  }
}
