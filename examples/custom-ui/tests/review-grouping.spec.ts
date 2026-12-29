import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

async function reviewXml(page: Page): Promise<{ bytes: Buffer; xml: string }> {
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Export DOCX' }).click();
  const path = await (await download).path();
  if (!path) throw new Error('The browser did not save the exported DOCX.');
  const bytes = await readFile(path);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) throw new Error('The document part is missing.');
  return { bytes, xml };
}

const revisionIds = (xml: string) => Array.from(xml.matchAll(/<w:(?:ins|del)\b[^>]*\bw:id="(\d+)"/g), (match) => match[1]);

test('groups adjacent revisions and a replacement summary without changing the DOCX', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await page.getByRole('link', { name: /Try custom tracked-change/ }).click();
  await expect(page.locator('#count')).toHaveText('4 cards · 7 open changes', { timeout: 120_000 });
  const groups = page.getByRole('complementary', { name: 'Review changes' });
  const adjacent = groups.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Adjacent insertions' }) });
  await expect(adjacent.getByRole('button', { name: /^Accept/ })).toHaveCount(3);
  const showGreen = adjacent.getByRole('button', { name: 'Show Insert “green”' });
  await showGreen.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('status').and(page.locator('#status'))).toHaveText('Showing change in document.');
  await expect(showGreen).toBeFocused();
  const replacement = groups.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Replacement summary' }) });
  await expect(replacement).toContainText('The small parcel ships on Friday. → The large parcel ships on Monday.');
  await expect(replacement.getByRole('button', { name: /^Accept/ })).toHaveCount(2);
  await expect(groups.getByRole('heading', { name: 'Replace “amber” with “teal”' })).toBeVisible();
  await expect(groups.getByRole('heading', { name: 'Replace “draft” with “final”' })).toBeVisible();
  await page.getByRole('combobox', { name: 'View', exact: true }).selectOption('individual');
  await expect(page.locator('#count')).toHaveText('7 cards · 7 open changes');
  const { xml } = await reviewXml(page);
  expect(revisionIds(xml)).toEqual(['101', '102', '103', '201', '202', '203', '204', '301', '302', '401', '402']);
});

test('decides individual members and preserves the remaining revisions on reopen', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 350 });
  await page.goto('/review-grouping.html');
  await expect(page.locator('#count')).toHaveText('4 cards · 7 open changes', { timeout: 120_000 });
  const adjacent = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Adjacent insertions' }) });
  await adjacent.getByRole('button', { name: 'Reject Insert “green”' }).click();
  await expect(page.getByRole('status').and(page.locator('#status'))).toHaveText('Change rejected.');
  await expect(page.locator('#count')).toHaveText('4 cards · 6 open changes');
  await page.getByRole('button', { name: 'Accept Replace “small” with “large”' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('status').and(page.locator('#status'))).toHaveText('Change accepted.');
  await expect(page.locator('#count')).toHaveText('4 cards · 5 open changes');
  const nextMember = page.getByRole('button', { name: 'Accept Replace “Friday” with “Monday”' });
  await expect(nextMember).toBeFocused();
  await expect(nextMember).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Reject Replace “Friday” with “Monday”' })).toBeVisible();
  const { bytes, xml } = await reviewXml(page);
  expect(revisionIds(xml)).toEqual(['101', '103', '203', '204', '301', '302', '401', '402']);
  expect(xml).not.toContain('>green ');
  await page.route('**/grouping-demo.docx', (route) => route.fulfill({ body: bytes, contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  await page.reload();
  await expect(page.locator('#count')).toHaveText('4 cards · 5 open changes', { timeout: 120_000 });
});

async function selectWord(page: Page, word: string) {
  const run = page.locator('#editor .superdoc-text-run').filter({ hasText: word }).first();
  await expect(run).toBeVisible();
  await run.scrollIntoViewIfNeeded();
  const point = await run.evaluate((span, word) => {
    const node = span.firstChild;
    if (!(node instanceof Text)) throw new Error('Expected a painted text run.');
    const start = node.data.indexOf(word);
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + word.length);
    const rect = range.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, word);
  await page.mouse.dblclick(point.x, point.y);
  await expect(page.locator('#start-comment')).toBeEnabled();
}

async function exportedComment(page: Page) {
  const { bytes, xml } = await reviewXml(page);
  const zip = await JSZip.loadAsync(bytes);
  const comments = await zip.file('word/comments.xml')!.async('string');
  return page.evaluate(({ xml, comments }) => {
    const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const notes = parser.parseFromString(comments, 'application/xml');
    return [...notes.getElementsByTagNameNS(ns, 'comment')].map((note) => {
      const id = note.getAttributeNS(ns, 'id');
      function marker(tag: string) {
        const matches = [...doc.getElementsByTagNameNS(ns, tag)].filter((node) => node.getAttributeNS(ns, 'id') === id);
        if (matches.length !== 1) throw new Error('Expected a single ' + tag);
        return matches[0];
      }
      const range = doc.createRange();
      range.setStartAfter(marker('commentRangeStart'));
      range.setEndBefore(marker('commentRangeEnd'));
      return { text: note.textContent, quote: range.toString() };
    });
  }, { xml, comments });
}

test('a custom composer returns focus on Escape and posts to the selected word', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/review-grouping.html');
  await expect(page.locator('#comment-count')).toHaveText('0 threads', { timeout: 120_000 });
  await selectWord(page, 'ordered');
  await page.keyboard.press('Control+Alt+m');
  const draft = page.getByLabel('Comment text');
  await expect(draft).toBeFocused();
  await draft.fill('Discard me');
  await draft.press('Escape');
  await expect(page.locator('#editor :focus')).toHaveCount(1);
  await page.getByRole('button', { name: 'Comment on selection' }).click();
  await expect(draft).toHaveValue('');
  await expect(page.locator('#comment-quote')).toHaveText('ordered');
  await draft.fill('Who placed the order?');
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.locator('#editor :focus')).toHaveCount(1);
  await expect(page.locator('#comment-list')).toContainText('Who placed the order?');
  expect(await exportedComment(page)).toEqual([{ text: 'Who placed the order?', quote: 'ordered' }]);
});

async function openSharedReview(page: Page) {
  test.setTimeout(180_000);
  const url = '/review-grouping.html?room=' + crypto.randomUUID();
  await page.goto(url + '&create');
  await expect(page.locator('#connection')).toHaveText('Connected', { timeout: 90_000 });
  const peer = await page.context().newPage();
  await peer.goto(url);
  await expect(peer.locator('#connection')).toHaveText('Connected', { timeout: 90_000 });
  return peer;
}

async function startDraft(page: Page, text: string) {
  await selectWord(page, 'ordered');
  await page.getByRole('button', { name: 'Comment on selection' }).click();
  await expect(page.locator('#comment-quote')).toHaveText('ordered');
  const draft = page.getByLabel('Comment text');
  await draft.fill(text);
  return draft;
}

test('a draft captured between unrelated peer edits posts on the first submission', async ({ page }) => {
  const text = 'Please check the order.';
  const peer = await openSharedReview(page);
  await selectWord(page, 'ordered');
  await selectWord(peer, 'unchanged');
  await peer.keyboard.press('ArrowLeft');
  const documentText = page.locator('#editor [role="document"]');
  await peer.keyboard.insertText('earlier ');
  await expect(documentText).toContainText('earlier');
  const draft = await startDraft(page, text);
  for (let i = 1; i <= 40; i++) {
    const word = `edit${i}`;
    await peer.keyboard.insertText(word + ' ');
    await expect(documentText).toContainText(word);
  }
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(draft).toBeHidden();
  for (const client of [page, peer]) await expect(client.locator('#comment-list')).toContainText(text);
  expect(await exportedComment(peer)).toEqual([{ text, quote: 'ordered' }]);
});

test('a peer replacement of the selected word keeps the draft until the reviewer confirms a new target', async ({ page }) => {
  const text = 'Please clarify the labels.';
  const peer = await openSharedReview(page);
  const draft = await startDraft(page, text);
  await selectWord(peer, 'ordered');
  await peer.keyboard.insertText('bought');
  await expect(page.locator('#editor .superdoc-text-run').filter({ hasText: 'bought' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add comment' }).click();
  const retry = page.getByRole('button', { name: 'Reselect text' });
  await expect(retry).toBeFocused();
  await expect(draft).toHaveValue(text);
  for (const client of [page, peer]) await expect(client.locator('#comment-count')).toHaveText('0 threads');
  await retry.click();
  await selectWord(page, 'labels');
  await page.getByRole('button', { name: 'Resume comment' }).click();
  await expect(page.locator('#comment-quote')).toHaveText('labels');
  await expect(draft).toHaveValue(text);
  await expect(peer.locator('#comment-count')).toHaveText('0 threads');
  await page.getByRole('button', { name: 'Add comment' }).click();
  for (const client of [page, peer]) await expect(client.locator('#comment-list')).toContainText(text);
  expect(await exportedComment(peer)).toEqual([{ text, quote: 'labels' }]);
});
