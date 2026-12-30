import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

// #region example
const docx = await superdoc.export({ triggerDownload: false });
// #endregion

export { docx };
