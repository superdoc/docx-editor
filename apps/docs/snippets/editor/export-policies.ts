import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

// #region example
const redline = await superdoc.export({
  triggerDownload: false,
  policies: {
    trackedChanges: 'review-preserving',
    comments: 'resolve',
    contentControls: 'flatten',
  },
});
// #endregion

export { redline };
