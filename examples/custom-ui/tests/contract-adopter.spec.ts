import { expect, test, type Page } from '@playwright/test';

const selectedText = 'Amazing';

async function openContractApp(page: Page) {
  await page.goto('/contract.html');
  const textRun = page.locator('.superdoc-text-run').filter({ hasText: selectedText }).first();
  await expect(textRun).toBeVisible();
  await textRun.dblclick();
  const button = page.getByRole('button', { name: 'Bold' });
  await expect(button).toBeEnabled({ timeout: 120_000 });
  return { textRun, button };
}

test('runs a custom command through the semantic contract', async ({ page }) => {
  const { textRun, button } = await openContractApp(page);

  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await expect(page.locator('#contract-status')).toHaveText('Bold applied.');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() => textRun.evaluate((element) => Number.parseInt(getComputedStyle(element).fontWeight, 10)))
    .toBeGreaterThanOrEqual(600);
});

test('rejects a stale capture before the custom command writes', async ({ page }) => {
  const { textRun, button } = await openContractApp(page);

  await button.dispatchEvent('mousedown');
  await page.evaluate(async () => {
    const superdoc = (window as Window & {
      contractSuperDoc?: {
        ui?: { selection?: { capture?: () => { selectionTarget?: { start?: unknown; end?: unknown } } | null } };
        activeEditor?: { doc?: { delete?: (input: unknown) => Promise<unknown> } };
      };
    }).contractSuperDoc;
    if (!superdoc) throw new Error('The SuperDoc instance is unavailable.');
    const remove = superdoc?.activeEditor?.doc?.delete;
    if (typeof remove !== 'function') throw new Error('The public document delete method is unavailable.');
    const capture = superdoc.ui?.selection?.capture?.();
    const start = capture?.selectionTarget?.start;
    const end = capture?.selectionTarget?.end;
    if (!start || !end) throw new Error('The selected range was not captured.');
    await remove({ target: { kind: 'selection', start, end }, behavior: 'exact' });
  });

  await button.dispatchEvent('click');
  await expect(page.locator('#contract-status')).toHaveText('The selection is no longer available. Select it again.');
  await expect
    .poll(() => textRun.evaluate((element) => Number.parseInt(getComputedStyle(element).fontWeight, 10)))
    .not.toBeGreaterThanOrEqual(600);
});
