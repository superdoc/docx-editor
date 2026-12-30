import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsxElementCounts } from '../scripts/mdx-elements.mts';

test('counts a demo that follows an escaped backtick', () => {
  const source = ['A literal \\` backtick.', '', '<ThemePlayground />', '', 'Then call `setTheme()`.'].join('\n');
  assert.equal(jsxElementCounts(source).get('ThemePlayground'), 1);
});

test('counts demos inline, nested in other components, and after front matter', () => {
  const source = [
    '---',
    'title: Theming <ThemePlayground />',
    '---',
    '',
    '<Tabs>',
    '  <Tab title="Live">',
    '    <ThemePlayground />',
    '  </Tab>',
    '</Tabs>',
    '',
    'Try it here: <ThemePlayground />.',
  ].join('\n');
  const counts = jsxElementCounts(source);
  assert.equal(counts.get('ThemePlayground'), 2);
  assert.equal(counts.get('Tabs'), 1);
  assert.equal(counts.get('Tab'), 1);
});

test('does not count demo tags shown as inline code or in code blocks', () => {
  const source = [
    'Render `<ThemePlayground />` or ``<ThemePlayground title="`x`" />`` anywhere.',
    '',
    '```mdx',
    '<ThemePlayground />',
    '```',
    '',
    '~~~~',
    '<ThemePlayground />',
    '~~~~',
  ].join('\n');
  assert.equal(jsxElementCounts(source).has('ThemePlayground'), false);
});
