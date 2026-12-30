import type { RefObject } from 'react';
import type { SuperDocInstance, SuperDocRef } from '@superdoc/react';

declare const editorRef: RefObject<SuperDocRef | null>;

export async function exportFromReact(example: (superdoc: SuperDocInstance) => Promise<unknown>): Promise<void> {
  // #region example
  const superdoc = editorRef.current?.getInstance();
  if (!superdoc) return;
  // #endregion
  await example(superdoc);
}
