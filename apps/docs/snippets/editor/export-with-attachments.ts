import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

// #region example
const metadata = new Blob([JSON.stringify({ document: 'sample-edited' })], { type: 'application/json' });

const bundle = await superdoc.export({
  exportedName: 'sample-edited',
  additionalFiles: [metadata],
  additionalFileNames: ['metadata.json'],
  triggerDownload: false,
});
// #endregion

export { bundle };
