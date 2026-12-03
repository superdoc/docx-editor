import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

// #region example
async function switchDocument(nextDocx: Blob): Promise<void> {
  const result = await superdoc.replaceDocument(nextDocx);
  if (!result.ok) {
    throw new Error(result.detail ?? result.reason ?? 'Could not open the next document.');
  }
}
// #endregion

export { switchDocument };
