import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUiMessage, type UiMessage } from '../../../shared/common/helpers/format-ui-message.js';
import { uiStrings, type UiStrings } from '../../../shared/common/ui-strings/index.js';

const outputPath = resolve(dirname(fileURLToPath(import.meta.url)), '../generated/interface-strings.md');

const AREA_TITLES: Readonly<Record<keyof UiStrings, string>> = {
  announcements: 'Screen reader announcements',
  bookmark: 'Bookmarks',
  cellBackground: 'Cell background',
  collaborators: 'Collaborators',
  colors: 'Color names',
  comments: 'Comments',
  common: 'Shared labels',
  contextMenu: 'Context menu',
  crossReference: 'Cross-references',
  editor: 'Editor',
  headerFooter: 'Headers and footers',
  linkInput: 'Link popup',
  loading: 'Loading screen',
  pageNumber: 'Page numbers',
  passwordPrompt: 'Password prompt',
  pasteOptions: 'Paste options',
  proofing: 'Proofing',
  search: 'Search and replace',
  splitCell: 'Split cells',
  styles: 'Styles',
  tableActions: 'Table actions',
  tableProperties: 'Table properties',
  toolbar: 'Toolbar',
  trackChanges: 'Tracked changes',
  untrackedTableChange: 'Untracked table changes',
  watermark: 'Watermarks',
};

type MessageArguments = { readonly names: Set<string>; plural: boolean };

function collectArguments(message: UiMessage, found: MessageArguments): MessageArguments {
  for (const part of message) {
    if (part.kind === 'argument') found.names.add(part.name);
    if (part.kind === 'plural') {
      found.names.add(part.name);
      found.plural = true;
      for (const branch of part.branches.values()) collectArguments(branch, found);
    }
  }
  return found;
}

function markdownText(text: string): string {
  return text.replace(/[\\`*_[\]<>|]/gu, (character) => `\\${character}`);
}

function row(key: string, english: string): string {
  const message = parseUiMessage(english);
  if (message instanceof Error) throw new Error(`${key}: ${message.message}`);
  const { names, plural } = collectArguments(message, { names: new Set(), plural: false });
  const placeholders = [...names].map((name) => `\`{${name}}\``).join(', ');
  return `| \`${key}\` | ${markdownText(english)} | ${placeholders} | ${plural ? 'Yes' : ''} |`;
}

const titles = new Map(Object.entries(AREA_TITLES));
const areas = Object.entries(uiStrings);
const sections = areas.map(([area, messages]) => {
  const title = titles.get(area);
  if (!title) throw new Error(`No title for the ${area} area in AREA_TITLES`);
  const rows = Object.entries(messages).map(([name, english]) => row(`${area}.${name}`, english));
  return [`### ${title}`, '', '| Key | English | Placeholders | Plural |', '| --- | --- | --- | --- |', ...rows].join(
    '\n',
  );
});

await writeFile(outputPath, `${sections.join('\n\n')}\n`, 'utf8');
const keyCount = areas.reduce((total, [, messages]) => total + Object.keys(messages).length, 0);
console.log(`Generated interface strings reference: ${keyCount} keys in ${areas.length} areas.`);
