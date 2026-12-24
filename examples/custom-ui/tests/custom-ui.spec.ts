import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

const selectedText = 'Amazing';

test('formats the DOCX with application-owned controls', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Export DOCX' })).toBeEnabled({ timeout: 120_000 });
  await expect(page.locator('.superdoc-toolbar')).toHaveCount(0);

  const textRun = page.locator('.superdoc-text-run').filter({ hasText: selectedText }).first();
  await expect(textRun).toBeVisible();
  await textRun.dblclick();

  const bold = page.getByRole('button', { name: 'Bold' });
  await expect(bold).toBeEnabled();
  await expect(bold).toHaveAttribute('aria-pressed', 'false');
  await bold.click();
  await expect(page.locator('#status')).toHaveText('Bold applied.');
  await expect(bold).toHaveAttribute('aria-pressed', 'true');

  const fontSize = page.getByRole('combobox', { name: 'Font size' });
  await expect(fontSize).toBeEnabled();
  await fontSize.focus();
  await fontSize.selectOption('18');
  await expect(page.locator('#status')).toHaveText('Font size updated.');
  await expect(fontSize).toHaveValue('18');

  const download = page.waitForEvent('download', { timeout: 120_000 });
  await page.getByRole('button', { name: 'Export DOCX' }).click();
  const path = await (await download).path();
  if (!path) throw new Error('The browser did not save the exported DOCX.');

  const zip = await JSZip.loadAsync(await readFile(path));
  const documentXml = await zip.file('word/document.xml')?.async('string');
  expect(documentXml).toBeTruthy();
  const selectedRun = documentXml
    ?.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)
    ?.find((run) => run.includes(`>${selectedText}</w:t>`));
  expect(selectedRun).toContain('<w:b');
  expect(selectedRun).toContain('<w:sz w:val="36"');
  expect(errors).toEqual([]);
});

test('fails closed when the selected text moves before the font-size change', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Export DOCX' })).toBeEnabled({ timeout: 120_000 });

  const textRun = page.locator('.superdoc-text-run').filter({ hasText: selectedText }).first();
  await expect(textRun).toBeVisible();
  await textRun.dblclick();

  const fontSize = page.getByRole('combobox', { name: 'Font size' });
  await expect(fontSize).toBeEnabled();
  await fontSize.focus();
  await page.evaluate(async () => {
    const superdoc = (window as Window & { superdoc?: any }).superdoc;
    const capture = superdoc?.ui.selection.capture();
    const start = capture?.selectionTarget?.start;
    if (!start) throw new Error('The selected range was not captured.');
    const point = { kind: 'selection', start, end: start };
    const receipt = await superdoc.activeEditor.doc.insert({ target: point, value: 'XYZ ' });
    if (!receipt?.success) throw new Error(`The prefix insertion failed: ${JSON.stringify(receipt)}`);
  });

  await fontSize.selectOption('18');
  await expect(page.locator('#status')).toHaveText('Could not restore the selected text: the document changed.');
  const selectedAfter = page.locator('.superdoc-text-run').filter({ hasText: selectedText }).first();
  await expect(selectedAfter).toBeVisible();
  await expect
    .poll(() => selectedAfter.evaluate((element) => getComputedStyle(element).fontSize))
    .not.toBe('24px');
});

test('inserts a table with an application-owned grid', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Export DOCX' })).toBeEnabled({ timeout: 120_000 });
  const textRun = page.locator('.superdoc-text-run').filter({ hasText: selectedText }).first();
  await expect(textRun).toBeVisible();
  await textRun.dblclick();

  const gridCell = page.getByRole('button', { name: 'Insert 2 × 2 table' });
  await expect(gridCell).toBeEnabled();
  await gridCell.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toHaveText('Inserted 2 × 2 table.');

  const download = page.waitForEvent('download', { timeout: 120_000 });
  await page.getByRole('button', { name: 'Export DOCX' }).click();
  const path = await (await download).path();
  if (!path) throw new Error('The browser did not save the exported DOCX.');

  const zip = await JSZip.loadAsync(await readFile(path));
  const documentXml = await zip.file('word/document.xml')?.async('string');
  expect(documentXml).toBeTruthy();
  const tables = documentXml?.match(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g) ?? [];
  expect(tables).toHaveLength(1);
  const table = tables[0];
  if (!table) throw new Error('The exported DOCX did not contain a table.');
  const rows = table.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g) ?? [];
  expect(rows).toHaveLength(2);
  expect(table.match(/<w:tc(?:\s[^>]*)?>/g) ?? []).toHaveLength(4);
  expect(errors).toEqual([]);
});

test('explains when table insertion is unavailable inside a table', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Export DOCX' })).toBeEnabled({ timeout: 120_000 });
  const textRun = page.locator('.superdoc-text-run').filter({ hasText: selectedText }).first();
  await expect(textRun).toBeVisible();
  await textRun.dblclick();

  const gridCell = page.getByRole('button', { name: 'Insert 2 × 2 table' });
  await gridCell.click();
  await expect(page.locator('#status')).toHaveText('Inserted 2 × 2 table.');
  await gridCell.click();
  await expect(page.locator('#status')).toHaveText('Move the cursor outside the table to insert another table.');
});

test('fails closed when the captured insertion point cannot be restored', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Export DOCX' })).toBeEnabled({ timeout: 120_000 });
  const textRun = page.locator('.superdoc-text-run').filter({ hasText: selectedText }).first();
  await expect(textRun).toBeVisible();
  await textRun.dblclick();

  const gridCell = page.getByRole('button', { name: 'Insert 2 × 2 table' });
  await gridCell.focus();
  await page.evaluate(() => {
    const superdoc = (window as Window & { superdoc?: any }).superdoc;
    const restore = superdoc?.ui.selection.restore;
    if (typeof restore !== 'function') throw new Error('The selection restore API is unavailable.');
    superdoc.ui.selection.restore = () => ({ ok: false, success: false, reason: 'target-unresolved' });
  });

  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toHaveText('Could not restore the insertion point.');
});
