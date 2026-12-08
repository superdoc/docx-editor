import type { SuperDoc } from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

declare const sd: SuperDoc;

const _removeDocumentParamsOk: AssertEqual<Parameters<SuperDoc['removeDocument']>, [documentId: string]> = true;
const _removeDocumentReturnOk: AssertEqual<ReturnType<SuperDoc['removeDocument']>, Promise<boolean>> = true;

const _removeDocumentResult: Promise<boolean> = sd.removeDocument('doc-id-1');

void [_removeDocumentParamsOk, _removeDocumentReturnOk, _removeDocumentResult];
