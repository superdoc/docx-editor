import type { BrowserDocumentApi, DocumentApi } from 'superdoc/ui';

declare const doc: DocumentApi;
declare const browserDoc: BrowserDocumentApi;

const headerStory = {
  kind: 'story',
  storyType: 'headerFooterPart',
  refId: 'rId7',
} as const;

const getInput: Parameters<DocumentApi['contentControls']['get']>[0] = {
  target: {
    kind: 'block',
    nodeType: 'sdt',
    nodeId: '642929878',
    story: headerStory,
  },
};

const syncControl = doc.contentControls.get(getInput);
const syncStory = syncControl.target.story;
if (syncStory?.storyType === 'headerFooterPart') {
  const syncRefId: string = syncStory.refId;
  void syncRefId;
}

type BrowserControl = Awaited<ReturnType<BrowserDocumentApi['contentControls']['get']>>;
declare const browserControl: BrowserControl;
const browserStory = browserControl.target.story;
if (browserStory?.storyType === 'headerFooterPart') {
  const browserRefId: string = browserStory.refId;
  void browserRefId;
}

browserDoc.contentControls.get(getInput);

void syncStory;
void browserStory;

const runInput = { ...getInput, includeRuns: true };
const syncRuns = doc.contentControls.getContent(runInput).runs;
const firstRun = syncRuns?.[0];
const directBold: boolean | null | undefined = firstRun?.direct.bold;
const sourceXml: string | undefined = firstRun?.source.xml;
const nestedControlPath: Array<string | number> | undefined = firstRun?.nestedControlPath;
async function readBrowserRuns(): Promise<ReturnType<DocumentApi['contentControls']['getContent']>> {
  return browserDoc.contentControls.getContent(runInput);
}
void directBold;
void sourceXml;
void nestedControlPath;
void readBrowserRuns;
