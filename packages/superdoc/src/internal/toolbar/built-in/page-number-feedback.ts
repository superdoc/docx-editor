import type { HeaderFooterKind } from '@superdoc/document-api';

const FLASH_CLASS = 'sd-page-number-flash';
const FLASH_MS = 1400;

const nextFrame = (view: Window): Promise<void> =>
  new Promise((resolve) => {
    if (typeof view.requestAnimationFrame === 'function') view.requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });

export async function flashPageNumberRegions(
  host: HTMLElement | null | undefined,
  kind: HeaderFooterKind,
): Promise<void> {
  const view = host?.ownerDocument?.defaultView;
  if (!host || !view) return;
  await nextFrame(view);
  await nextFrame(view);
  const viewportHeight = view.innerHeight;
  const regions = Array.from(host.querySelectorAll(`[data-sd-headerfooter-kind="${kind}"]`)).filter((region) => {
    const rect = region.getBoundingClientRect();
    return rect.height > 0 && rect.bottom > 0 && rect.top < viewportHeight;
  });
  for (const region of regions) {
    region.classList.remove(FLASH_CLASS);
    region.classList.add(FLASH_CLASS);
    view.setTimeout(() => region.classList.remove(FLASH_CLASS), FLASH_MS);
  }
}
