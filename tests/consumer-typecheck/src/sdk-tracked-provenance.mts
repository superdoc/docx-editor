import { createSuperDocClient, type InvokeOptions } from '../../../packages/sdk/langs/node/dist/index.js';

import type { createDocApi } from '../../../packages/sdk/langs/node/dist/generated/client.js';

declare const rawDocument: ReturnType<typeof createDocApi>;
declare const client: ReturnType<typeof createSuperDocClient>;
declare const document: Awaited<ReturnType<typeof client.open>>;

const profile = { author: { name: 'Historical reviewer' }, date: '2024-01-02T03:04:05Z', revisionId: '420001' };
const insertion = { value: 'Proposal', changeMode: 'tracked', ...profile } satisfies Parameters<
  typeof document.insert
>[0];
const paragraph = { text: 'Paragraph', changeMode: 'tracked', ...profile } satisfies Parameters<
  typeof document.create.paragraph
>[0];
const clipboard = {
  payload: { items: [{ kind: 'string', type: 'text/plain', data: 'Clipboard' }] },
  target: { kind: 'documentEnd' },
  changeMode: 'tracked',
  ...profile,
} satisfies Parameters<typeof document.clipboard.insert>[0];

(await document.insert(insertion)).receipt.success satisfies boolean;
(await rawDocument.insert({ ...insertion, doc: 'proposal.docx' })).receipt.success satisfies boolean;
const boundHasNoTopLevelSuccess: 'success' extends keyof Awaited<ReturnType<typeof document.insert>> ? false : true =
  true;
const rawHasNoTopLevelSuccess: 'success' extends keyof Awaited<ReturnType<typeof rawDocument.insert>> ? false : true =
  true;
boundHasNoTopLevelSuccess satisfies true;
rawHasNoTopLevelSuccess satisfies true;
(await document.create.paragraph(paragraph)).success satisfies boolean;
(await document.clipboard.insert(clipboard)).success satisfies boolean;

type ProvenanceOptions = Extract<keyof InvokeOptions, 'author' | 'date' | 'revisionId'>;
const paramsOnly: ProvenanceOptions extends never ? true : false = true;
paramsOnly satisfies true;
