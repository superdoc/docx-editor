type ReplaceSession = { getSnapshot: () => unknown };

type ReplaceContinuationDeps<S extends ReplaceSession> = {
  getCurrentSession: () => S | null;
  applySlice: (snapshot: unknown) => void;
  onSettled: () => void;
};

export function createReplaceContinuation<S extends ReplaceSession>(
  session: S,
  { getCurrentSession, applySlice, onSettled }: ReplaceContinuationDeps<S>,
): () => void {
  return () => {
    if (session === getCurrentSession()) {
      try {
        applySlice(session.getSnapshot());
      } catch {}
    }
    onSettled();
  };
}
