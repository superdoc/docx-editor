import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

test.use({ actionTimeout: 15_000 });

async function images(page: Page) {
  return page.evaluate(async () => {
    const doc = window.collaborationExample.activeEditor?.doc;
    if (!doc) throw new Error('Document unavailable');
    const listed = await doc.images.list({});
    return { ...listed, items: await Promise.all(listed.items.map(image => doc.images.get({ imageId: image.sdImageId }))) };
  });
}

async function selected(page: Page) {
  return page.evaluate(() => window.collaborationExample.ui.selection.getSnapshot().selectedImage?.sdImageId ?? null);
}

async function paintedImage(page: Page, placement: string) {
  const image = page.locator(`img[alt="SD6247 synthetic ${placement}"]`);
  const frame = page.locator('.superdoc-inline-image-clip-wrapper, .superdoc-image-fragment').filter({ has: image }).first();
  return await frame.count() ? frame : image;
}

async function clickImage(page: Page, placement: string) {
  const frame = await paintedImage(page, placement);
  await expect(frame).toBeVisible();
  await frame.scrollIntoViewIfNeeded();
  const bounds = await frame.boundingBox();
  if (!bounds) throw new Error(`Missing ${placement} picture bounds`);
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}

async function stripe(page: Page, placement: string) {
  const png = await (await paintedImage(page, placement)).screenshot();
  return page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Screenshot pixel reader unavailable');
    context.drawImage(bitmap, 0, 0);
    return [...context.getImageData(Math.floor(bitmap.width / 10), Math.floor(bitmap.height / 2), 1, 1).data];
  }, [...png]);
}

test('retains a local clicked picture through peer edits and invalidates peer deletion and replacement', async ({ browser }) => {
  test.setTimeout(300_000);
  const fixture = await readFile(new URL('../../custom-ui/public/images.docx', import.meta.url));
  const context = await browser.newContext();
  await context.route('**/sample.docx', route => route.fulfill({
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', body: fixture,
  }));
  const author = await context.newPage();
  const peer = await context.newPage();
  try {
    await author.goto('/?mode=create&user=Alex');
    await expect(author.locator('#status')).toHaveText('Connected.', { timeout: 120_000 });
    await peer.goto('/?user=Sam');
    await expect(peer.locator('#status')).toHaveText('Connected.', { timeout: 120_000 });
    await author.evaluate(() => {
      const toolbar = document.createElement('div');
      toolbar.id = 'image-tools';
      const input = document.createElement('input'); input.setAttribute('aria-label', 'Image width');
      toolbar.appendChild(input); document.body.prepend(toolbar);
      window.collaborationExample.ui.selection.registerExternalToolbar(toolbar);
    });
    const original = await images(author);
    await clickImage(author, 'inline');
    await expect.poll(() => selected(author)).toBe(original?.items[0]?.sdImageId);
    await author.getByRole('textbox', { name: 'Image width' }).click();
    await peer.evaluate(async () => {
      await window.collaborationExample.activeEditor?.doc?.create.paragraph({ text: 'Peer keeps this text.', at: { kind: 'documentEnd' } });
    });
    await expect(author.locator('#editor')).toContainText('Peer keeps this text.');
    await expect.poll(() => selected(author)).toBe(original?.items[0]?.sdImageId);
    await expect(author.locator('[data-sd-image-resize-border]')).toHaveCount(1);
    await peer.evaluate(async () => {
      const doc = window.collaborationExample.activeEditor?.doc;
      const listed = await doc?.images.list({});
      const all = doc && listed ? await Promise.all(listed.items.map(image => doc.images.get({ imageId: image.sdImageId }))) : [];
      const other = all.find(image => image.properties.placement === 'floating');
      if (!doc || !other) throw new Error('Floating picture unavailable');
      await doc.images.setSize({ imageId: other.sdImageId, size: { width: 180, height: 108, unit: 'px' } });
    });
    await expect.poll(async () => (await images(author))?.items[1]).toEqual((await images(peer))?.items[1]);
    await expect.poll(() => selected(author)).toBe(original?.items[0]?.sdImageId);
    const siblingPixels = await Promise.all([author, peer].map(async page => ({
      png: await (await paintedImage(page, 'floating')).screenshot(),
      frame: await (await paintedImage(page, 'floating')).boundingBox(),
      targetFrame: await (await paintedImage(page, 'inline')).boundingBox(),
    })));
    for (const page of [author, peer]) await expect.poll(() => stripe(page, 'inline')).toEqual([0, 255, 0, 255]);
    await author.evaluate(async () => {
      const target = window.collaborationExample.ui.selection.getSnapshot().selectedImage;
      if (!target) throw new Error('Local target lost after peer change');
      const receipt = await window.collaborationExample.activeEditor?.doc?.images.crop({ imageId: target.sdImageId, crop: { left: 25 } });
      if (!receipt?.success) throw new Error(`Inline crop rejected: ${JSON.stringify(receipt)}`);
    });
    await expect.poll(() => images(peer)).toEqual(await images(author));
    for (const [index, page] of [author, peer].entries()) {
      await expect.poll(() => stripe(page, 'inline'), { timeout: 15_000 }).toEqual([255, 0, 0, 255]);
      expect(await (await paintedImage(page, 'inline')).boundingBox()).toEqual(siblingPixels[index]?.targetFrame);
      expect(await (await paintedImage(page, 'floating')).boundingBox()).toEqual(siblingPixels[index]?.frame);
      expect(await (await paintedImage(page, 'floating')).screenshot()).toEqual(siblingPixels[index]?.png);
    }
    await author.evaluate(async () => { await window.collaborationExample.activeEditor?.doc?.history.undo(); });
    await expect.poll(() => images(peer)).toEqual(await images(author));
    for (const page of [author, peer]) await expect.poll(() => stripe(page, 'inline'), { timeout: 15_000 }).toEqual([0, 255, 0, 255]);
    await author.evaluate(async () => { await window.collaborationExample.activeEditor?.doc?.history.redo(); });
    await expect.poll(() => images(peer)).toEqual(await images(author));
    for (const page of [author, peer]) await expect.poll(() => stripe(page, 'inline'), { timeout: 15_000 }).toEqual([255, 0, 0, 255]);
    await Promise.all([
      author.evaluate(async () => { await window.collaborationExample.activeEditor?.doc?.create.paragraph({ text: 'Author concurrent text.', at: { kind: 'documentEnd' } }); }),
      peer.evaluate(async () => { await window.collaborationExample.activeEditor?.doc?.create.paragraph({ text: 'Peer concurrent text.', at: { kind: 'documentEnd' } }); }),
    ]);
    for (const page of [author, peer]) {
      await expect(page.locator('#editor')).toContainText('Author concurrent text.');
      await expect(page.locator('#editor')).toContainText('Peer concurrent text.');
    }
    await clickImage(author, 'floating');
    await expect.poll(() => selected(author)).toBe(original?.items[1]?.sdImageId);
    await author.getByRole('textbox', { name: 'Image width' }).click();
    const floatingBefore = await Promise.all([author, peer].map(async page => ({
      frame: await (await paintedImage(page, 'floating')).boundingBox(),
      sibling: await (await paintedImage(page, 'inline')).screenshot(),
    })));
    await author.evaluate(async () => {
      const target = window.collaborationExample.ui.selection.getSnapshot().selectedImage;
      if (!target) throw new Error('Floating public target unavailable');
      const receipt = await window.collaborationExample.activeEditor?.doc?.images.crop({ imageId: target.sdImageId, crop: { left: 25 } });
      if (!receipt?.success) throw new Error(`Floating crop rejected: ${JSON.stringify(receipt)}`);
    });
    await expect.poll(() => images(peer)).toEqual(await images(author));
    for (const [index, page] of [author, peer].entries()) {
      await expect.poll(() => stripe(page, 'floating'), { timeout: 15_000 }).toEqual([0, 0, 255, 255]);
      expect(await (await paintedImage(page, 'floating')).boundingBox()).toEqual(floatingBefore[index]?.frame);
      expect(await (await paintedImage(page, 'inline')).screenshot()).toEqual(floatingBefore[index]?.sibling);
    }
    await author.evaluate(async () => { await window.collaborationExample.activeEditor?.doc?.history.undo(); });
    await expect.poll(() => images(peer)).toEqual(await images(author));
    for (const page of [author, peer]) await expect.poll(() => stripe(page, 'floating'), { timeout: 15_000 }).toEqual([0, 255, 0, 255]);
    await author.evaluate(async () => { await window.collaborationExample.activeEditor?.doc?.history.redo(); });
    await expect.poll(() => images(peer)).toEqual(await images(author));
    for (const page of [author, peer]) await expect.poll(() => stripe(page, 'floating'), { timeout: 15_000 }).toEqual([0, 0, 255, 255]);
    await expect.poll(() => selected(author)).toBe(original?.items[1]?.sdImageId);
    await expect(author.getByRole('textbox', { name: 'Image width' })).toBeFocused();
    const late = await context.newPage();
    await late.goto('/?user=Taylor');
    await expect(late.locator('#status')).toHaveText('Connected.', { timeout: 120_000 });
    await expect.poll(() => images(late)).toEqual(await images(peer));
    await expect.poll(() => stripe(late, 'inline'), { timeout: 15_000 }).toEqual([255, 0, 0, 255]);
    await expect.poll(() => stripe(late, 'floating'), { timeout: 15_000 }).toEqual([0, 0, 255, 255]);
    await peer.evaluate(async () => {
      const doc = window.collaborationExample.activeEditor?.doc;
      const listed = await doc?.images.list({});
      const all = doc && listed ? await Promise.all(listed.items.map(image => doc.images.get({ imageId: image.sdImageId }))) : [];
      const target = all.find(image => image.properties.placement === 'floating');
      if (!doc || !target) throw new Error('Peer target unavailable');
      await doc.images.delete({ imageId: target.sdImageId });
    });
    await expect.poll(() => selected(author)).toBeNull();
    await expect(author.locator('img[alt="SD6247 synthetic floating"]')).toHaveCount(0);
    await expect(author.getByRole('textbox', { name: 'Image width' })).toBeFocused();
    await expect.poll(() => images(late)).toEqual(await images(peer));
    await expect(late.locator('#editor')).toContainText('Peer keeps this text.');
    const download = peer.waitForEvent('download');
    await peer.getByRole('button', { name: 'Export DOCX' }).click();
    const file = await (await download).path();
    if (!file) throw new Error('No peer export');
    const zip = await JSZip.loadAsync(await readFile(file));
    expect(await zip.file('word/document.xml')?.async('string')).toContain('Peer keeps this text.');
    const exported = [...await readFile(file)];
    await peer.evaluate(async bytes => {
      await window.collaborationExample.replaceDocument(new Uint8Array(bytes));
    }, exported);
    for (const page of [author, peer]) {
      await expect(page.locator('#editor')).toContainText('Author concurrent text.');
      await expect(page.locator('#editor')).toContainText('Peer concurrent text.');
    }
    await expect.poll(() => images(author)).toEqual(await images(peer));
    for (const page of [author, peer]) await expect.poll(() => stripe(page, 'inline'), { timeout: 15_000 }).toEqual([255, 0, 0, 255]);
    await clickImage(author, 'inline');
    await expect.poll(() => selected(author)).toBe(original?.items[0]?.sdImageId);
    await peer.evaluate(async () => {
      const response = await fetch('/sample.docx');
      await window.collaborationExample.replaceDocument(await response.blob());
    });
    await expect.poll(() => selected(author)).toBeNull();
    await expect.poll(async () => (await images(author))?.items.map(image => image.sdImageId))
      .toEqual(original?.items.map(image => image.sdImageId));
  } finally {
    await context.close();
  }
});
