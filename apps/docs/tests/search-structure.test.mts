import assert from 'node:assert/strict';
import { test } from 'node:test';
import { structure } from 'fumadocs-core/mdx-plugins';
import { groupYjsSearchParagraphs, remarkSearchTableRows, searchStructureOptions } from '../lib/search-structure.ts';

const lookupPage = `
## Removed exports

Every entry below was removed.

| v1 | v2 | Migration | Notes |
| --- | --- | --- | --- |
| \`Editor\` | \`superdoc.activeEditor\` | Redesign | Mount through \`SuperDoc\` instead. |
| \`PresentationEditor\` | | No equivalent | |

> Options for a reading pass.
>
> | Option | Effect |
> | --- | --- |
> | \`countsOnly\` | Return counts only |
`;

const catalogPage = `
## Toolbar

Use these keys in \`translations\`.

| Key | English | Placeholders | Plural |
| --- | --- | --- | --- |
| \`toolbar.bold\` | Bold | | |
| \`comments.moreReplies\` | {count} more replies | \`{count}\` | Yes |
`;

function searchContents(markdown: string) {
  return structure(markdown, [remarkSearchTableRows], searchStructureOptions).contents;
}

test('indexes each table body row as one entry under its heading, without the header row, inside blockquotes too', () => {
  assert.deepEqual(searchContents(lookupPage), [
    { heading: 'removed-exports', content: 'Every entry below was removed.' },
    {
      heading: 'removed-exports',
      content: '`Editor` · `superdoc.activeEditor` · Redesign · Mount through `SuperDoc` instead.',
    },
    { heading: 'removed-exports', content: '`PresentationEditor` · No equivalent' },
    { heading: 'removed-exports', content: 'Options for a reading pass.' },
    { heading: 'removed-exports', content: '`countsOnly` · Return counts only' },
  ]);
});

test('indexes catalog rows with their key and English text', () => {
  assert.deepEqual(searchContents(catalogPage), [
    { heading: 'toolbar', content: 'Use these keys in `translations`.' },
    { heading: 'toolbar', content: '`toolbar.bold` · Bold' },
    {
      heading: 'toolbar',
      content: '`comments.moreReplies` · \\{count} more replies · `{count}` · Yes',
    },
  ]);
});

test('groups short Yjs paragraphs without changing other pages, table rows or section targets', () => {
  const data = structure(lookupPage, [remarkSearchTableRows], searchStructureOptions);
  const first = data.contents[0]!;
  const extra = { ...first, content: 'Check the room.' };
  const long = { ...first, content: 'x'.repeat(600) };
  const next = { heading: 'next', content: 'Next section.' };
  data.contents.unshift(extra, long, extra);
  data.contents.push(extra, next);
  const original = structuredClone(data);
  const grouped = groupYjsSearchParagraphs('/editor/collaboration/yjs-model', data);
  assert.deepEqual(grouped.contents, [
    extra,
    long,
    { ...first, content: extra.content + '\n' + first.content },
    ...original.contents.slice(4),
  ]);
  assert.deepEqual(grouped.headings, original.headings);
  assert.deepEqual(data, original);
  assert.equal(groupYjsSearchParagraphs('/editor/collaboration/overview', data), data);
});
