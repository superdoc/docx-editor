export async function redoWithReceipt<T extends {
  history: { redo(): Promise<unknown> };
  collaboration: { waitForServerReceipt(options: { timeoutMs: number }): Promise<unknown> };
  close(options: { discard: true }): Promise<unknown>;
}>(document: T, options: { timeoutMs: number; isRefusal(error: unknown): boolean; isSessionReleased(error: unknown): boolean; rejoin(): Promise<T> }) {
  let localResult: unknown;
  try { localResult = await document.history.redo(); }
  catch (error) { return { status: 'unconfirmed' as const, document, error }; }
  try {
    await document.collaboration.waitForServerReceipt({ timeoutMs: options.timeoutMs });
    return { status: 'received' as const, document, localResult };
  } catch (error) {
    if (!options.isRefusal(error)) return { status: 'unconfirmed' as const, document, error };
    let closeError: unknown;
    try { await document.close({ discard: true }); }
    catch (failure) {
      if (!options.isSessionReleased(failure)) throw failure;
      closeError = failure;
    }
    return { status: 'incomplete' as const, document: await options.rejoin(), error, ...(closeError ? { closeError } : {}) };
  }
}
