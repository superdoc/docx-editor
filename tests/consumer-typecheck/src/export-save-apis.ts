import type { ExportParams, SuperDoc } from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

declare const sd: SuperDoc;

const _exportParamsOk: AssertEqual<Parameters<SuperDoc['export']>, [params?: ExportParams]> = true;
const _exportReturnOk: AssertEqual<ReturnType<SuperDoc['export']>, Promise<Blob>> = true;
const _exportedBlob: Promise<Blob> = sd.export({ commentsType: 'external', triggerDownload: false });
void _exportedBlob;

type ExportEditorsOpts = {
  commentsType?: ExportParams['commentsType'];
  isFinalDoc?: boolean;
  policies?: ExportParams['policies'];
  fieldsHighlightColor?: string | null;
};
const _exportEditorsParamsOk: AssertEqual<
  Parameters<SuperDoc['exportEditorsToDOCX']>,
  [options?: ExportEditorsOpts]
> = true;
const _exportEditorsReturnOk: AssertEqual<ReturnType<SuperDoc['exportEditorsToDOCX']>, Promise<Blob[]>> = true;
const _docxBlobs: Promise<Blob[]> = sd.exportEditorsToDOCX({ commentsType: 'external', isFinalDoc: false });
void _docxBlobs;

const _saveReturnOk: AssertEqual<ReturnType<SuperDoc['save']>, Promise<void>> = true;
const _saved: Promise<void> = sd.save();
void _saved;

void [_exportParamsOk, _exportReturnOk, _exportEditorsParamsOk, _exportEditorsReturnOk, _saveReturnOk];
