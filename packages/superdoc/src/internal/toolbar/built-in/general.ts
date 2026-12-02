export const findElementBySelector = (selector: string | HTMLElement | null | undefined): HTMLElement | null => {
  if (!selector) return null;
  if (typeof selector !== 'string') {
    return selector instanceof HTMLElement ? selector : null;
  }
  if (selector.startsWith('#') || selector.startsWith('.')) {
    return document.querySelector(selector);
  }
  return document.getElementById(selector);
};
