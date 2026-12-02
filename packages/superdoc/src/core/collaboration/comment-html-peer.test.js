import { describe, expect, it } from 'vitest';
import { unref } from 'vue';
import * as Y from 'yjs';
import { addYComment } from './collaboration-comments.js';
import { loadCommentsFromYdoc } from './helpers.js';
import { sanitizeCommentHtml } from '../../components/CommentsLayer/comment-html.js';

const PEER_BODY =
  '<p>Looks good <b>to me</b></p>' +
  '<img src="x" onerror="globalThis.__sdPeerProbe=1">' +
  '<script>globalThis.__sdPeerProbe=2</script>' +
  '<svg onload="globalThis.__sdPeerProbe=3"></svg>' +
  '<a href="javascript:globalThis.__sdPeerProbe=4">open</a>' +
  '<span data-type="mention" name="&quot; onmouseover=&quot;x" email="a@b.c" onclick="x">@A</span>';

function syncedPeers() {
  const writer = new Y.Doc();
  const reader = new Y.Doc();
  writer.on('update', (update) => Y.applyUpdate(reader, update));
  return { writer, reader };
}

describe('comment bodies written by a collaboration peer', () => {
  it('reach the other client unchanged and render without active content', () => {
    const { writer, reader } = syncedPeers();
    addYComment(
      writer.getArray('comments'),
      writer,
      { comment: { commentId: 'c-1', commentText: PEER_BODY, creatorName: '<img src=x onerror=1>' } },
      { name: 'peer' },
    );
    const superdoc = { ydoc: reader, commentsStore: { commentsList: [] } };

    expect(loadCommentsFromYdoc(superdoc)).toBe(true);
    const [comment] = superdoc.commentsStore.commentsList;
    expect(unref(comment.commentText)).toBe(PEER_BODY);

    const host = document.createElement('div');
    host.innerHTML = sanitizeCommentHtml(unref(comment.commentText));

    expect(host.querySelector('img, script, svg, [onerror], [onload], [onclick], [onmouseover]')).toBeNull();
    expect(host.querySelector('a')).toBeNull();
    expect(host.querySelector('b')?.textContent).toBe('to me');
    expect(host.querySelector('span[data-type="mention"]')?.getAttribute('name')).toBe('" onmouseover="x');
    expect(host.textContent).toContain('open');
  });
});
