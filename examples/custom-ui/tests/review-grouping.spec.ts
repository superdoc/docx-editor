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
  await page.getByRole('link', { name: 'Try custom tracked-change grouping' }).click();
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
