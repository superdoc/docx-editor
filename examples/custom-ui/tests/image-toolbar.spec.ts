import { expect, test, type Page } from '@playwright/test';

test.use({ actionTimeout: 15_000 });

async function selectedId(page: Page) {
  return page.evaluate(() => window.customUiExample.ui.selection.getSnapshot().selectedImage?.sdImageId ?? null);
}

async function imageDetails(page: Page) {
  return page.evaluate(async () => {
    const doc = window.customUiExample.activeEditor?.doc;
    if (!doc) throw new Error('Document unavailable');
    const listed = await doc.images.list({});
    return { ...listed, items: await Promise.all(listed.items.map(image => doc.images.get({ imageId: image.sdImageId }))) };
  });
}

async function openImages(page: Page) {
  await page.goto('/?images');
  await expect(page.getByRole('button', { name: 'Export DOCX' })).toBeEnabled({ timeout: 120_000 });
  await expect(page.locator('img[alt="SD6247 synthetic floating"]')).toBeVisible();
}

async function paintedImage(page: Page, placement: string) {
  const image = page.locator(`img[alt="SD6247 synthetic ${placement}"]`);
  const frame = page.locator('.superdoc-inline-image-clip-wrapper, .superdoc-image-fragment').filter({ has: image }).first();
  return await frame.count() ? frame : image;
}

async function leftStripe(page: Page, png: Buffer) {
  return page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Screenshot pixel reader unavailable');
    context.drawImage(bitmap, 0, 0);
    return [...context.getImageData(Math.floor(bitmap.width / 10), Math.floor(bitmap.height / 2), 1, 1).data];
  }, [...png]);
}

test('resizes the exact clicked inline and floating pictures through focused application inputs', async ({ page }) => {
  test.setTimeout(240_000);
  await openImages(page);
  const before = await imageDetails(page);
  expect(before?.items).toHaveLength(2);
  for (const [index, placement] of ['inline', 'floating'].entries()) {
    const image = page.locator(`img[alt="SD6247 synthetic ${placement}"]`);
    await image.click();
    await expect.poll(() => selectedId(page)).toBe(before?.items[index]?.sdImageId);
    const originalPixels = await (await paintedImage(page, placement)).screenshot();
    expect(await leftStripe(page, originalPixels)).toEqual([0, 255, 0, 255]);
    const otherPlacement = placement === 'inline' ? 'floating' : 'inline';
    const otherPixels = await (await paintedImage(page, otherPlacement)).screenshot();
    await page.getByRole('spinbutton', { name: 'Width' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Width' })).toBeFocused();
    await page.getByRole('spinbutton', { name: 'Width' }).fill('140');
    await page.keyboard.press('Backspace');
    await expect(page.getByRole('spinbutton', { name: 'Width' })).toHaveValue('14');
    await page.getByRole('spinbutton', { name: 'Width' }).fill('140');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('spinbutton', { name: 'Height' })).toBeFocused();
    await expect.poll(() => selectedId(page)).toBe(before?.items[index]?.sdImageId);
    await expect(page.locator('#selected-image')).toHaveText(`Selected image: ${before?.items[index]?.sdImageId}`);
    await expect(page.locator('[data-sd-image-resize-border]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Resize image' }).click();
    await expect(page.locator('#image-status')).toHaveText('Image resized.');
    await expect.poll(async () => (await paintedImage(page, placement)).boundingBox().then(box => box && Math.round(box.width))).toBe(140);
    await expect.poll(async () => (await paintedImage(page, placement)).boundingBox().then(box => box && Math.round(box.height))).toBe(84);
    const after = await imageDetails(page);
    expect(after?.items[index]?.properties.placement).toBe(placement);
    const targetBefore = before.items[index];
    const targetAfter = after.items[index];
    if (!targetBefore || !targetAfter) throw new Error('Selected picture disappeared');
    expect({ ...targetAfter, properties: {
      ...targetAfter.properties, size: targetBefore.properties.size,
    } }).toEqual(targetBefore);
    expect(targetAfter.properties.size).toEqual({ width: 140, height: 84, unit: 'px' });
    const other = 1 - index;
    expect(after?.items[other]).toEqual(before?.items[other]);
    expect(await (await paintedImage(page, otherPlacement)).screenshot()).toEqual(otherPixels);
    if (before && after) before.items = after.items;
  }
  await page.getByRole('spinbutton', { name: 'Width' }).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => selectedId(page)).toBeNull();
  await expect(page.getByRole('button', { name: 'Crop left 25%' })).toBeDisabled();
  await expect(page.locator('[data-sd-image-resize-border]')).toHaveCount(0);
});

for (const placement of ['inline', 'floating']) {
  test(`visibly crops only the clicked ${placement} picture from the application toolbar`, async ({ page }) => {
    test.setTimeout(180_000);
    await openImages(page);
    const before = await imageDetails(page);
    const index = placement === 'inline' ? 0 : 1;
    const target = before.items[index];
    if (!target) throw new Error('Picture unavailable');
    await page.locator(`img[alt="SD6247 synthetic ${placement}"]`).click();
    await expect.poll(() => selectedId(page)).toBe(target.sdImageId);
    const frame = await paintedImage(page, placement);
    const frameBefore = await frame.boundingBox();
    const otherPlacement = placement === 'inline' ? 'floating' : 'inline';
    const otherFrame = await paintedImage(page, otherPlacement);
    const otherBefore = await otherFrame.screenshot();
    const otherBounds = await otherFrame.boundingBox();
    expect(await leftStripe(page, await frame.screenshot())).toEqual([0, 255, 0, 255]);
    await page.getByRole('button', { name: 'Crop left 25%' }).click();
    await expect(page.locator('#image-status')).toHaveText('Image cropped.');
    const after = await imageDetails(page);
    expect(after.items[index]?.properties.crop?.left).toBe(25);
    expect(after.items[1 - index]).toEqual(before.items[1 - index]);
    await expect.poll(async () => leftStripe(page, await (await paintedImage(page, placement)).screenshot()), { timeout: 15_000 })
      .toEqual(placement === 'inline' ? [255, 0, 0, 255] : [0, 0, 255, 255]);
    expect(await (await paintedImage(page, placement)).boundingBox()).toEqual(frameBefore);
    expect(await otherFrame.boundingBox()).toEqual(otherBounds);
    expect(await otherFrame.screenshot()).toEqual(otherBefore);
  });
}

test('distinguishes adjacent text glyphs from clicked pictures and preserves ordinary typing', async ({ page }) => {
  test.setTimeout(240_000);
  await openImages(page);
  const blockId = await page.evaluate(async () => {
    const doc = window.customUiExample.activeEditor?.doc;
    if (!doc) throw new Error('Document unavailable');
    const before = new Set((await doc.images.list({})).items.map(image => image.sdImageId));
    const paragraph = await doc.create.paragraph({ text: 'BEFORE AFTER', at: { kind: 'documentEnd' } });
    if (!paragraph.success) throw new Error(`Synthetic paragraph rejected: ${JSON.stringify(paragraph)}`);
    const blocks = await doc.blocks.list({ nodeTypes: ['paragraph'], includeText: true });
    const block = blocks.blocks.find(item => item.text === 'BEFORE AFTER');
    if (!block) throw new Error('Synthetic adjacent text unavailable');
    const canvas = document.createElement('canvas');
    canvas.width = 200; canvas.height = 120;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Synthetic image generator unavailable');
    context.fillStyle = '#ff0000'; context.fillRect(0, 0, 200, 120);
    const image = await doc.create.image({ src: canvas.toDataURL('image/png'), size: { width: 200, height: 120, unit: 'px' }, at: {
      kind: 'inParagraph', target: { kind: 'block', nodeType: 'paragraph', nodeId: block.nodeId }, offset: 7,
    } });
    if (!image.success) throw new Error(`Synthetic adjacent image rejected: ${JSON.stringify(image)}`);
    const inserted = (await doc.images.list({})).items.find(item => !before.has(item.sdImageId));
    if (!inserted) throw new Error('Synthetic adjacent image unavailable');
    const alt = await doc.images.setAltText({ imageId: inserted.sdImageId, description: 'SD6247 adjacent inline' });
    if (!alt.success) throw new Error(`Synthetic image description rejected: ${JSON.stringify(alt)}`);
    return block.nodeId;
  });
  const inline = page.locator('img[alt="SD6247 adjacent inline"]');
  for (const text of ['BEFORE', 'AFTER']) {
    await inline.click();
    await expect.poll(() => selectedId(page)).not.toBeNull();
    const glyphs = page.locator('.superdoc-text-run').filter({ hasText: text }).first();
    await glyphs.click();
    await expect.poll(() => selectedId(page)).toBeNull();
    await expect.poll(() => page.evaluate(async () => {
      const current = await window.customUiExample.activeEditor?.doc?.selection.current();
      return { empty: current?.empty, blockId: current?.selectionTarget?.start.kind === 'text' ? current.selectionTarget.start.blockId : null };
    })).toEqual({ empty: true, blockId });
    await expect.poll(() => page.evaluate(async before => {
      const current = await window.customUiExample.activeEditor?.doc?.selection.current();
      const point = current?.selectionTarget?.start;
      return point?.kind === 'text' && (before ? point.offset > 0 && point.offset < 7 : point.offset >= 7);
    }, text === 'BEFORE')).toBe(true);
  }
  await inline.click();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => selectedId(page)).toBeNull();
  await page.keyboard.type('Typed beside picture.');
  await expect(page.locator('#editor')).toContainText('Typed beside picture.');
});

test('clears explicit text selection, deletion, reused-ID replacement and destruction', async ({ page }) => {
  test.setTimeout(240_000);
  await openImages(page);
  const inline = page.locator('img[alt="SD6247 synthetic inline"]');
  await inline.click();
  await expect.poll(() => selectedId(page)).not.toBeNull();
  const firstId = await selectedId(page);
  await page.locator('.superdoc-text-run').filter({ hasText: 'Synthetic text between pictures' }).first().dblclick();
  await expect.poll(() => selectedId(page)).toBeNull();
  await expect.poll(() => page.evaluate(() => window.customUiExample.ui.selection.capture()?.empty)).toBe(false);
  await inline.click();
  await expect.poll(() => selectedId(page)).toBe(firstId);
  await page.evaluate(async () => {
    const response = await fetch('/images.docx');
    await window.customUiExample.replaceDocument(await response.blob());
  });
  await expect.poll(() => selectedId(page)).toBeNull();
  await expect(page.getByRole('button', { name: 'Resize image' })).toBeDisabled();
  const reused = await imageDetails(page);
  expect(reused?.items[0]?.sdImageId).toBe(firstId);
  await inline.click();
  await expect.poll(() => selectedId(page)).toBe(firstId);
  await page.keyboard.press('Delete');
  await expect(inline).toHaveCount(0);
  await expect.poll(() => selectedId(page)).toBeNull();
  await page.locator('img[alt="SD6247 synthetic floating"]').click();
  await expect.poll(() => selectedId(page)).not.toBeNull();
  await page.evaluate(() => window.customUiExample.destroy());
  await expect.poll(() => selectedId(page)).toBeNull();
  await expect(page.getByRole('button', { name: 'Crop left 25%' })).toBeDisabled();
});
