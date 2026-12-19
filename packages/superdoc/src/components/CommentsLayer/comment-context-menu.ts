import { isPlainObject } from '../../helpers/object-guards.js';
import type { SuperDoc } from '../../core/SuperDoc.js';
import { isAllowed, PERMISSIONS } from '../../core/collaboration/permissions.js';
import { isV2CommentsAdapter } from '../../stores/helpers/v2-review-adapters.js';
import type { useCommentsStore } from '../../stores/comments-store.js';
import { isCommentResolved } from './comment-params.js';
import { isCommentOwnedByUser } from './comment-ownership.js';

type CommentsStore = Pick<ReturnType<typeof useCommentsStore>, 'getConfig' | 'pendingComment' | 'resolveCommentV2'>;

export function createCommentContextMenu(superdoc: SuperDoc, store: CommentsStore, documentId: string) {
  const currentAdapter = (editor: typeof superdoc.activeEditor) => {
    if (editor?.documentId !== documentId) return null;
    const adapter = editor.v2Comments;
    return isV2CommentsAdapter(adapter) ? adapter : null;
  };
  async function readTarget(activeIds: readonly string[]) {
    const ids = [...new Set(activeIds)];
    const editor = superdoc.activeEditor;
    const adapter = currentAdapter(editor);
    if (!ids.length || !adapter?.selectVisibleReviewComments) return null;
    const ownsTarget = () => superdoc.activeEditor === editor && currentAdapter(editor) === adapter;
    const result = await adapter.selectVisibleReviewComments({ targetIds: ids });
    if (!ownsTarget() || !result.ok || result.unresolvedIds?.length) return null;
    const rows = (result.items ?? []).flatMap((item) => {
      if (!isPlainObject(item)) return [];
      const comment = adapter.mapV2CommentToUseCommentInput(item, { fileId: documentId, fileType: 'docx' });
      if (!comment?.commentId) return [];
      const importedAuthor =
        isPlainObject(item.importedAuthor) && typeof item.importedAuthor.name === 'string'
          ? { name: item.importedAuthor.name }
          : comment.importedAuthor;
      return [
        {
          comment: { ...comment, commentId: comment.commentId, origin: item.origin, importedAuthor },
          status: item.status,
          aliases: [comment.commentId, comment.importedId, item.rawOoxmlId],
          parent: item.rootCommentId ?? comment.parentCommentId,
        },
      ];
    });
    const find = (id: unknown) => {
      const matches = rows.filter((row) => row.aliases.includes(id));
      return matches.length === 1 ? matches[0] : undefined;
    };
    const roots = ids.map((id) => {
      let row = find(id);
      const visited = new Set<string>();
      while (row?.parent) {
        if (visited.has(row.comment.commentId)) return null;
        visited.add(row.comment.commentId);
        row = find(row.parent);
      }
      return row ?? null;
    });
    const root = roots[0];
    if (
      !root ||
      root.status !== 'open' ||
      roots.some((row) => row !== root) ||
      root.comment.trackedChange ||
      isCommentResolved(root.comment) ||
      root.comment.trackedChangeParentId ||
      root.comment.trackedChangeThreadParentId
    )
      return null;
    const canResolve = () => {
      const config = superdoc.config;
      const policy = superdoc.interactionConfig?.comments;
      if (
        !ownsTarget() ||
        config.documentMode === 'viewing' ||
        store.pendingComment ||
        store.getConfig.readOnly ||
        store.getConfig.allowResolve === false ||
        policy?.readOnly ||
        policy?.allowResolve === false ||
        adapter.getCapabilityState?.('review.commentResolve')?.canWrite !== true
      )
        return false;
      return isAllowed(
        isCommentOwnedByUser(root.comment, config.user) ? PERMISSIONS.RESOLVE_OWN : PERMISSIONS.RESOLVE_OTHER,
        config.role,
        config.isInternal,
        { superdoc, currentUser: config.user, comment: root.comment },
      );
    };
    return {
      commentId: root.comment.commentId,
      canResolve: canResolve(),
      async resolve(isCurrent: () => boolean) {
        if (!canResolve() || !isCurrent()) return { ok: false };
        return store.resolveCommentV2({ superdoc, commentId: root.comment.commentId });
      },
    };
  }
  return { resolveTarget: readTarget };
}
