import type { SuperDoc } from 'superdoc';
import type { CommentsSlice, SelectionCapture } from 'superdoc/ui';

function element<T extends HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

export function attachComments(editor: SuperDoc): () => void {
  const { comments, selection } = editor.ui;
  const start = element<HTMLButtonElement>('#start-comment');
  const dialog = element<HTMLDialogElement>('#comment-composer');
  const form = element<HTMLFormElement>('#comment-composer form');
  const quote = element('#comment-quote');
  const draft = element<HTMLTextAreaElement>('#comment-text');
  const submit = element<HTMLButtonElement>('#add-comment');
  const cancel = element<HTMLButtonElement>('#cancel-comment');
  const reselect = element<HTMLButtonElement>('#reselect-comment');
  const message = element('#comment-composer [role="status"]');
  const status = element('#comments-status');
  const count = element('#comment-count');
  const list = element('#comment-list');
  const events = new AbortController();
  const { signal } = events;
  let capture: SelectionCapture | null = null;
  let pending = false;

  function update() {
    const current = selection.getSnapshot();
    start.disabled = dialog.open || current.status !== 'ready' || current.empty;
    start.textContent = draft.value && !dialog.open ? 'Resume comment' : 'Comment on selection';
    draft.readOnly = pending;
    cancel.disabled = pending;
    submit.disabled = pending || !capture || !draft.value.trim();
  }

  function begin() {
    if (pending || dialog.open) return;
    capture = selection.capture();
    if (!capture) {
      status.textContent = 'Select text to comment.';
      return;
    }
    quote.textContent = capture.quotedText;
    message.textContent = '';
    reselect.hidden = true;
    submit.hidden = false;
    dialog.showModal();
    draft.focus();
    update();
  }

  function finish(result: string, keepDraft = false) {
    if (pending) return;
    dialog.close();
    if (!keepDraft) draft.value = '';
    status.textContent = result;
    if (capture) selection.restore(capture);
    capture = null;
    editor.focus();
    update();
  }

  function resumeLater() {
    finish('Select a passage, then choose Resume comment to check the new quote.', true);
  }

  start.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
  start.addEventListener('click', begin, { signal });
  element('#editor').addEventListener('keydown', (event) => {
    if (event.repeat || event.shiftKey || !(event.ctrlKey || event.metaKey) || !event.altKey || event.code !== 'KeyM') return;
    event.preventDefault();
    event.stopPropagation();
    begin();
  }, { capture: true, signal });
  draft.addEventListener('input', update, { signal });
  cancel.addEventListener('click', () => finish('Comment canceled.'), { signal });
  reselect.addEventListener('click', resumeLater, { signal });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (capture) finish('Comment canceled.');
    else resumeLater();
  }, { signal });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = draft.value.trim();
    if (pending || !capture || !text) return;
    pending = true;
    update();
    try {
      const receipt = await comments.createFromCapture(capture, { text });
      if (signal.aborted) return;
      if (receipt.success) {
        pending = false;
        finish('Comment added.');
      } else if (receipt.failure.code === 'PRECONDITION_FAILED' || receipt.failure.code === 'TARGET_NOT_FOUND') {
        capture = null;
        message.textContent = 'The document changed. Reselect the passage to keep your draft.';
        submit.hidden = true;
        reselect.hidden = false;
        reselect.focus();
      } else {
        message.textContent = receipt.failure.message;
      }
    } catch {
      if (!signal.aborted) message.textContent = 'Could not add the comment. Your draft is still here.';
    } finally {
      pending = false;
      if (!signal.aborted) update();
    }
  }, { signal });

  function render({ items, listStatus }: CommentsSlice) {
    if (listStatus !== 'ready') {
      count.textContent = 'Loading comments…';
      return;
    }
    const threads = items.filter((comment) => !comment.parentCommentId);
    count.textContent = `${threads.length} ${threads.length === 1 ? 'thread' : 'threads'}`;
    const focusedId = document.activeElement instanceof HTMLButtonElement && list.contains(document.activeElement)
      ? document.activeElement.dataset.commentId : undefined;
    let restoreFocus: HTMLButtonElement | undefined;
    list.replaceChildren(...threads.map((thread) => {
      const row = document.createElement('li');
      const body = document.createElement('p');
      body.textContent = thread.text || 'Comment without text';
      const show = document.createElement('button');
      show.type = 'button';
      show.dataset.commentId = thread.id;
      if (focusedId === thread.id) restoreFocus = show;
      show.textContent = 'Show in document';
      show.onclick = async () => {
        if (!comments.setActive(thread.id)) {
          status.textContent = 'This comment is no longer available.';
          return;
        }
        try {
          const result = await comments.scrollTo(thread.id);
          if (!signal.aborted) status.textContent = result.success ? 'Showing comment.' : 'Could not find this comment.';
        } catch {
          if (!signal.aborted) status.textContent = 'Could not find this comment.';
        }
      };
      row.append(body, show);
      return row;
    }));
    restoreFocus?.focus({ preventScroll: true });
  }

  const stopSelection = selection.observe(update);
  const stopComments = comments.observe(render);
  update();
  return () => {
    events.abort();
    stopSelection();
    stopComments();
    dialog.close();
    draft.value = '';
    list.replaceChildren();
  };
}
