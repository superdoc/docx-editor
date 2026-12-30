import type { DocumentApi, BrowserDocumentApi } from 'superdoc/ui';
import type {
  TrackedInsertionMutationOptions,
  TrackedReplaceMutationOptions,
  NativeOoxmlInsertInput,
  NativeOoxmlReplaceInput,
} from '@superdoc/document-api';

type Assert<T extends true> = T;
type _SourceIdIsString = Assert<
  TrackedInsertionMutationOptions['revisionId'] extends string | undefined ? true : false
>;
type _ReplacementHasNoSourceId = Assert<'revisionId' extends keyof TrackedReplaceMutationOptions ? false : true>;
type _PreservationIsBoolean = Assert<
  NativeOoxmlInsertInput['preserveRevisionIds'] extends boolean | undefined ? true : false
>;

declare const doc: DocumentApi;
declare const browserDoc: BrowserDocumentApi;
const options = {
  changeMode: 'tracked',
  author: { name: 'External reviewer' },
  date: '2024-01-02T03:04:05Z',
  revisionId: '420001',
} satisfies TrackedInsertionMutationOptions;
const text = doc.insert({ value: 'Tracked source' }, options);
const paragraph = doc.create.paragraph({ text: 'Tracked paragraph' }, { ...options, revisionId: '420002' });
const clipboard = doc.clipboard.insert(
  {
    payload: { items: [{ kind: 'string', type: 'text/plain', data: 'Tracked clipboard' }] },
    target: { kind: 'documentEnd' },
  },
  { ...options, revisionId: '420003' },
);
const invoked = doc.invoke<'insert'>({ operationId: 'insert', input: { value: 'Invoked source' }, options });
const successes: boolean[] = [text.success, paragraph.success, clipboard.success, invoked.success];
void successes;

const native: NativeOoxmlInsertInput = {
  type: 'ooxml',
  namespaces: { w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' },
  value: '<w:p/>',
  preserveRevisionIds: true,
};
const replaced: NativeOoxmlReplaceInput = {
  ...native,
  target: { kind: 'block', nodeType: 'paragraph', nodeId: 'paragraph' },
};
void doc.insert(native);
void doc.replace(replaced);

async function browserReceipts() {
  const inserted = await browserDoc.insert({ value: 'Browser source' }, options);
  const created = await browserDoc.create.paragraph({ text: 'Browser paragraph' }, options);
  const pasted = await browserDoc.clipboard.insert(
    { payload: { items: [{ kind: 'string', type: 'text/plain', data: 'Browser clipboard' }] } },
    options,
  );
  const invoked = await browserDoc.invoke<'insert'>({
    operationId: 'insert',
    input: { value: 'Browser invoked source' },
    options,
  });
  const accepted: boolean[] = [inserted.success, created.success, pasted.success, invoked.success];
  return accepted;
}
void browserReceipts;
