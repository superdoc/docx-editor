import { SuperDoc } from 'superdoc';
import type { CommandExecutionResult, TrackChangesItem, TrackChangesSlice } from 'superdoc/ui';
import 'superdoc/style.css';
import { attachBold } from './bold';
import { attachComments } from './custom-comments';

function element<T extends HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

const view = element<HTMLSelectElement>('#view');
const count = element<HTMLParagraphElement>('#count');
const status = element<HTMLParagraphElement>('#status');
const cards = element<HTMLDivElement>('#cards');
const reviewHeading = element<HTMLHeadingElement>('#review-heading');
const exportButton = element<HTMLButtonElement>('#export');
const fixtureInsertions = new Set(['101', '102', '103']);

function titleForFixtureGroup(change: TrackChangesItem): string | null {
  const target = change.navigationTarget;
  if (target?.story.storyType !== 'body') return null;
  const source = change.sourceIds;
  if (target.blockId === '000003A1' && change.type === 'insertion' && fixtureInsertions.has(source?.wordIdInsert ?? '')) {
    return 'Adjacent insertions';
  }
  if (target.blockId === '000003A2' && change.type === 'replacement' && ['201', '203'].includes(source?.wordIdDelete ?? '')) {
    return 'Replacement summary';
  }
  return null;
}

const rowKey = (change: TrackChangesItem) => JSON.stringify([change.address.story ?? null, change.id]);
const decisionTarget = (change: TrackChangesItem) => ({ id: change.id, story: change.address.story });

type Card = { title: string; changes: TrackChangesItem[]; grouped: boolean };
type ReviewFocus = { action: string; targets: string[] };
let latest: TrackChangesSlice | undefined;
let stop: (() => void) | undefined;
let pending = false;
let focusDuringLoading: ReviewFocus | undefined;
let editor: SuperDoc;

function description(change: TrackChangesItem): string {
  const before = change.deletedText;
  const after = change.insertedText;
  if (before && after) return `Replace “${before}” with “${after}”`;
  if (after) return `Insert “${after.trim()}”`;
  if (before) return `Delete “${before.trim()}”`;
  return change.excerpt ?? change.subtype ?? change.type;
}

function button(label: 'Show' | 'Accept' | 'Reject', change: TrackChangesItem, action: () => Promise<void>): HTMLButtonElement {
  const result = document.createElement('button');
  result.type = 'button';
  result.textContent = label;
  result.dataset.reviewAction = label;
  result.dataset.reviewTarget = rowKey(change);
  if (pending) result.setAttribute('aria-disabled', 'true');
  result.addEventListener('click', () => {
    if (!pending) void action().catch(() => { status.textContent = 'The action failed.'; });
  });
  return result;
}

function focusedReviewButtons(): ReviewFocus | undefined {
  const focused = document.activeElement;
  if (focused === reviewHeading) return focusDuringLoading;
  if (!(focused instanceof HTMLButtonElement) || !cards.contains(focused)) return undefined;
  const action = focused.dataset.reviewAction;
  if (!action) return undefined;
  const matching = [...cards.querySelectorAll('button')].filter((button) => button.dataset.reviewAction === action);
  const index = matching.indexOf(focused);
  const ordered = [...matching.slice(index), ...matching.slice(0, index).reverse()];
  const targets = ordered.map((button) => button.dataset.reviewTarget).filter((target) => target !== undefined);
  return { action, targets };
}

async function decide(decision: 'accept' | 'reject', change: TrackChangesItem): Promise<void> {
  if (pending || latest?.listStatus !== 'ready') return;
  pending = true;
  render();
  try {
    const review = editor.ui.trackChanges;
    const target = decisionTarget(change);
    const result = decision === 'accept' ? await review.acceptAsync(target) : await review.rejectAsync(target);
    status.textContent = decisionMessage(result, decision);
  } finally {
    pending = false;
    render();
  }
}

function decisionMessage(result: CommandExecutionResult, decision: 'accept' | 'reject'): string {
  if (result === true || (result !== false && result.success)) return decision === 'accept' ? 'Change accepted.' : 'Change rejected.';
  return result === false ? 'The review decision is unavailable.' : result.failure.message;
}

function render(): void {
  const focus = focusedReviewButtons();
  const restoringAfterLoading = document.activeElement === reviewHeading;
  focusDuringLoading = undefined;
  cards.replaceChildren();
  view.disabled = pending || latest?.listStatus !== 'ready';
  exportButton.disabled = pending || latest?.listStatus !== 'ready';
  if (latest?.listStatus !== 'ready') {
    count.textContent = 'Loading changes…';
    focusDuringLoading = focus;
    if (focus) reviewHeading.focus({ preventScroll: true });
    return;
  }
  const grouped = new Map<string, Card>();
  for (const change of latest.items) {
    const title = view.value === 'grouped' ? titleForFixtureGroup(change) : null;
    const key = title === null ? rowKey(change) : title;
    const card = grouped.get(key) ?? { title: title ?? description(change), changes: [], grouped: title !== null };
    card.changes.push(change);
    grouped.set(key, card);
  }
  count.textContent = `${grouped.size} cards · ${latest.total} open changes`;
  for (const card of grouped.values()) {
    const article = document.createElement('article');
    const heading = document.createElement('h3');
    heading.textContent = card.title;
    article.append(heading);
    if (card.title === 'Replacement summary' && card.changes.length === 2) {
      const summary = document.createElement('p');
      summary.textContent = 'The small parcel ships on Friday. → The large parcel ships on Monday.';
      article.append(summary);
    }
    const actions = document.createElement('ul');
    for (const change of card.changes) {
      const row = document.createElement('li');
      const label = document.createElement('p');
      label.textContent = description(change);
      if (card.grouped) row.append(label);
      const controls = document.createElement('div');
      controls.className = 'controls';
      const reveal = button('Show', change, async () => {
        const target = decisionTarget(change);
        const review = editor.ui.trackChanges;
        const result = review.setActive(target) && await review.scrollTo(target);
        status.textContent = result && result.success ? 'Showing change in document.' : 'This change could not be shown.';
      });
      const accept = button('Accept', change, () => decide('accept', change));
      const reject = button('Reject', change, () => decide('reject', change));
      for (const control of [reveal, accept, reject]) {
        control.setAttribute('aria-label', `${control.textContent} ${label.textContent}`);
      }
      controls.append(reveal, accept, reject);
      row.append(controls);
      actions.append(row);
    }
    article.append(actions);
    cards.append(article);
  }
  if (focus) {
    const buttons = new Map([...cards.querySelectorAll('button')]
      .filter((button) => button.dataset.reviewAction === focus.action)
      .map((button) => [button.dataset.reviewTarget, button]));
    const next = focus.targets.map((target) => buttons.get(target)).find(Boolean);
    if (next) {
      const sameTarget = next.dataset.reviewTarget === focus.targets[0];
      next.focus({ preventScroll: sameTarget && !restoringAfterLoading });
    } else {
      reviewHeading.focus({ preventScroll: true });
    }
  }
}

const params = new URLSearchParams(location.search);
const room = params.get('room');
const creating = params.has('create');
const name = creating ? 'Editor' : 'Reviewer';
const port = 1254 + Number(import.meta.env.VITE_SUPERDOC_EXAMPLE_PORT_OFFSET ?? 0);
const connection = element<HTMLSpanElement>('#connection');
if (room) connection.textContent = 'Connecting…';

editor = new SuperDoc({
  selector: '#editor',
  document: room ? {
    url: '/grouping-demo.docx',
    id: 'review',
    type: 'docx',
    collaboration: {
      providerType: 'hocuspocus',
      serverUrl: `ws://127.0.0.1:${port}`,
      documentId: room,
      roomMode: creating ? 'create' : 'join',
    },
  } : '/grouping-demo.docx',
  user: { name, email: `${name.toLowerCase()}@example.com` },
  ui: false,
  documentMode: 'suggesting',
  onCollaborationReady: () => { connection.textContent = 'Connected'; },
  onReady: ({ superdoc }) => {
    stop?.();
    const stopBold = attachBold(superdoc, element<HTMLButtonElement>('#bold'), status);
    const stopComments = attachComments(superdoc);
    const stopReview = superdoc.ui.trackChanges.observe((snapshot) => {
      latest = snapshot;
      render();
    });
    stop = () => {
      stopBold();
      stopComments();
      stopReview();
    };
  },
  onException: () => { status.textContent = 'The document could not be opened.'; },
});

reviewHeading.addEventListener('blur', () => { focusDuringLoading = undefined; });
view.addEventListener('change', render);
exportButton.addEventListener('click', async () => {
  if (pending) return;
  pending = true;
  render();
  try {
    await editor.export({ exportType: ['docx'], exportedName: 'custom-review' });
  } catch {
    status.textContent = 'The document could not be exported.';
  } finally {
    pending = false;
    render();
  }
});
window.addEventListener('beforeunload', () => {
  stop?.();
  editor.destroy();
});
