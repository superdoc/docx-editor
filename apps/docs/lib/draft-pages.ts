import type { MetaData, PageData, Source } from 'fumadocs-core/source';

type DraftAwareConfig = { pageData: PageData & { draft?: boolean }; metaData: MetaData };

const frontmatterBlock = /^---\r?\n([\s\S]*?)\r?\n---/u;
const draftFlag = /^draft:[ \t]+(?:true|True|TRUE)[ \t]*(?:#.*)?$/mu;

export function isDraftPageSource(pageText: string) {
  return draftFlag.test(frontmatterBlock.exec(pageText)?.[1] ?? '');
}

export function withoutDraftPages<Config extends DraftAwareConfig>(
  source: Source<Config>,
  includeDrafts: boolean,
): Source<Config> {
  if (includeDrafts) return source;
  return { ...source, files: source.files.filter((file) => file.type !== 'page' || file.data.draft !== true) };
}
