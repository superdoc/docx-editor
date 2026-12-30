import { expect, test, type Page } from '@playwright/test';

const edit = 'LOCALIZATIONEDITMARKER';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

test.describe('with an English browser', () => {
  test.use({ locale: 'en-US' });

  test('switches the built-in UI to Portuguese and keeps edits', async ({ page }) => {
    test.setTimeout(240_000);
    const errors = collectErrors(page);

    await page.goto('/');
    const picker = page.getByLabel('Language');
    await expect(picker).toBeEnabled({ timeout: 120_000 });
    await expect(picker).toHaveValue('en');
    await expect(page.getByRole('button', { name: 'Bold', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Find in contract', exact: true })).toBeVisible();

    const textRun = page.locator('#editor .superdoc-text-run').first();
    await expect(textRun).toBeVisible({ timeout: 60_000 });
    await textRun.click();
    await page.keyboard.type(edit);
    await expect(page.locator('#editor')).toContainText(edit);

    await picker.selectOption('pt-BR');
    await expect(picker).toBeEnabled({ timeout: 120_000 });
    await expect(page.locator('#toolbar [role="toolbar"][lang="pt-BR"]')).toBeAttached();
    await expect(page.getByRole('button', { name: 'Bold', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Buscar no contrato', exact: true })).toBeVisible();
    await expect(page.locator('#editor')).toContainText(edit);
    expect(errors).toEqual([]);
  });
});

test.describe('with a Portuguese browser', () => {
  test.use({ locale: 'pt-PT' });

  test('starts in Brazilian Portuguese from navigator.languages', async ({ page }) => {
    test.setTimeout(240_000);
    const errors = collectErrors(page);

    await page.goto('/');
    const picker = page.getByLabel('Language');
    await expect(picker).toBeEnabled({ timeout: 120_000 });
    await expect(picker).toHaveValue('pt-BR');
    await expect(page.locator('#toolbar [role="toolbar"][lang="pt-BR"]')).toBeAttached();
    await expect(page.getByRole('button', { name: 'Bold', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Buscar no contrato', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
