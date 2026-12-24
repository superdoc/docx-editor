import type { SelectionTarget } from '../../public/ui/types.js';
import { selectionTargetFromTextTarget } from '../../public/ui/selection-targets.js';
import type { CommentsStoreHost } from '../comments-store.js';
import type { V2CommentsAdapter } from './v2-review-adapters.js';

type CommentSelection = {
  readonly generation: (() => number) | undefined;
  readonly sourceRevision: (() => Promise<string>) | undefined;
  getLifetime: () => AbortSignal | undefined;
};

const deepActiveElement = (doc: Document | null): Element | null => {
  let active = doc?.activeElement ?? null;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
};

/** Retain only the initiating card's local selection ownership, never a dialog's lifetime. */
export async function captureDeletedCommentSelection(
  owner: CommentsStoreHost,
  adapter: V2CommentsAdapter,
  commentId: string,
  isCurrentAdapter: () => boolean,
  commentSelection: (editor: CommentsStoreHost['activeEditor']) => CommentSelection,
) {
  const editor = owner.activeEditor;
  const doc = editor?.doc;
  const comments = doc?.comments;
  const getComment = comments?.get;
  const { generation, sourceRevision, getLifetime } = commentSelection(editor);
  const lifetime = getLifetime();
  const bridge = owner.ui?.selection;
  if (!getComment || !generation || !sourceRevision || !lifetime || lifetime.aborted || !bridge) return null;
  const documentId = editor?.documentId;
  const adapterDocumentId = adapter.documentId;
  const initialGeneration = generation();
  const focusDocument = typeof document === 'undefined' ? null : document;
  const initialFocus = deepActiveElement(focusDocument);
  let focusChanged = false;
  const onFocus = () => {
    if (deepActiveElement(focusDocument) !== initialFocus) focusChanged = true;
  };
  focusDocument?.addEventListener('focusin', onFocus);
  const dispose = () => {
    focusDocument?.removeEventListener('focusin', onFocus);
    lifetime.removeEventListener('abort', dispose);
  };
  lifetime.addEventListener('abort', dispose, { once: true });
  const current = (expectedGeneration = initialGeneration) =>
    !focusChanged &&
    !lifetime.aborted &&
    owner.activeEditor === editor &&
    editor?.doc === doc &&
    editor?.documentId === documentId &&
    adapter.documentId === adapterDocumentId &&
    isCurrentAdapter() &&
    getLifetime() === lifetime &&
    generation() === expectedGeneration;
  const readTarget = async (): Promise<SelectionTarget | null> => {
    const comment = await getComment.call(comments, { commentId });
    const target = comment?.target;
    if (!target || target.kind !== 'text') return null;
    const converted = selectionTargetFromTextTarget(target);
    return converted
      ? structuredClone({
          ...converted,
          ...(target.coordinateSpace ? { coordinateSpace: target.coordinateSpace } : {}),
        })
      : null;
  };
  let target: SelectionTarget | null = null;
  let revision: number;
  try {
    const rawRevision = await sourceRevision();
    revision = Number(rawRevision);
    if (!/^\d+$/.test(rawRevision) || !Number.isSafeInteger(revision) || !current()) {
      dispose();
      return null;
    }
    target = await readTarget();
    if (!target || !current() || (await sourceRevision()) !== rawRevision) {
      dispose();
      return null;
    }
  } catch {
    dispose();
    return null;
  }
  return {
    dispose,
    async refresh() {
      try {
        if (!current() || (await sourceRevision()) !== String(revision)) {
          target = null;
          return;
        }
        target = await readTarget();
        if (!current() || (await sourceRevision()) !== String(revision)) target = null;
      } catch {
        target = null;
      }
    },
    async apply() {
      try {
        const deletedRevision = String(revision + 1);
        if (!target || !current() || (await sourceRevision()) !== deletedRevision || !current()) return;
        const applied = bridge.applyAndWait(target);
        const appliedGeneration = generation();
        const result = await applied;
        if (
          !result.ok ||
          !current(appliedGeneration) ||
          (await sourceRevision()) !== deletedRevision ||
          !current(appliedGeneration)
        )
          return;
        await editor?.focus?.({ restoreSelection: false });
      } catch {}
    },
  };
}
