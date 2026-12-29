import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

// #region example
superdoc.setHighContrastMode(true);

document.addEventListener('focusin', () => {
  console.log('Focus moved to', document.activeElement);
});
// #endregion
