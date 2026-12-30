import type { BrowserDocumentApi, DocumentApi } from 'superdoc/ui';

type Assert<T extends true> = T;
type Input = Parameters<DocumentApi['documentProperties']['update']>[0];
type Properties = Awaited<ReturnType<DocumentApi['documentProperties']['get']>>;
type Keys = Assert<keyof Properties extends 'title' | 'subject' | 'author' | 'keywords' | 'description' ? true : false>;
type UnknownKey = Assert<'unknown' extends keyof Input['properties'] ? false : true>;
type WrongValue = Assert<number extends NonNullable<Input['properties']['title']> ? false : true>;
type Values = Assert<Properties['author'] extends string | null ? true : false>;

declare const doc: DocumentApi;
declare const browserDoc: BrowserDocumentApi;
const input: Input = { properties: { title: 'Title', author: null, description: '' } };
const result: ReturnType<DocumentApi['documentProperties']['update']> = doc.documentProperties.update(input);
const browserResult: ReturnType<BrowserDocumentApi['documentProperties']['get']> = browserDoc.documentProperties.get();
export type DocumentPropertyChecks = [Keys, UnknownKey, WrongValue, Values];
void result;
void browserResult;
