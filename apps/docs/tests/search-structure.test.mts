import assert from 'node:assert/strict';
import { test } from 'node:test';
import { structure } from 'fumadocs-core/mdx-plugins';
import { remarkSearchTableRows, searchStructureOptions } from '../lib/search-structure.ts';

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
    { heading: 'toolbar', content: '`comments.moreReplies` · \\{count} more replies · `{count}` · Yes' },
  ]);
});
