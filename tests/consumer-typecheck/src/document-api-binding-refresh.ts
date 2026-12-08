import type { BrowserDocumentApi, ContentControlBindingRefreshResult } from 'superdoc/ui';
import { executeContentControlsRefreshBindings, type ContentControlsAdapter } from '@superdoc/document-api';

declare const doc: BrowserDocumentApi;
declare const adapter: Pick<ContentControlsAdapter, 'refreshBindings'>;

const input: Parameters<BrowserDocumentApi['contentControls']['refreshBindings']>[0] = {
  storeItemId: '{11111111-2222-4333-8444-555555555555}',
};
const refreshed: ReturnType<BrowserDocumentApi['contentControls']['refreshBindings']> =
  doc.contentControls.refreshBindings(input, { changeMode: 'tracked', dryRun: true });
const adapterInput: Parameters<typeof executeContentControlsRefreshBindings>[1] = input;
const adapterOptions: Parameters<typeof executeContentControlsRefreshBindings>[2] = { expectedRevision: '1' };
const adapterResult: Promise<ContentControlBindingRefreshResult> = executeContentControlsRefreshBindings(
  adapter,
  adapterInput,
  adapterOptions,
);
void adapterResult;
void Promise.resolve(refreshed).then((result: ContentControlBindingRefreshResult) => {
  if (result.success) {
    const count: number = result.updatedCount;
    const mode: 'direct' | 'tracked' = result.appliedChangeMode;
    void [count, mode];
  } else {
    const code: string = result.failure.code;
    void code;
  }
});
