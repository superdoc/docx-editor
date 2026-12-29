import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WordCompatibilitySummary } from '../components/embeds/word-compatibility-summary.tsx';
import { isRecord } from '../lib/object-guards.ts';
import {
  compatibilitySummary,
  ratingColumns,
  ratings,
  renderWordCompatibilityMarkdown,
  type RatingKey,
} from '../lib/word-compatibility.ts';

const dataUrl = new URL('../lib/word-compatibility-data.json', import.meta.url);
const stylesUrl = new URL('../components/docs-components.css', import.meta.url);

type Tally = { counts: Record<string, number>; applicable: number };

function tally(values: readonly unknown[]): Tally {
  const counts: Record<string, number> = Object.fromEntries(ratings.map((rating) => [rating, 0]));
  for (const value of values) {
    assert.ok(typeof value === 'string' && value in counts, `unexpected rating ${String(value)}`);
    counts[value] += 1;
  }
  return { counts, applicable: values.length - counts['N/A'] };
}

async function sourceRows(): Promise<Record<string, unknown>[]> {
  const parsed: unknown = JSON.parse(await readFile(dataUrl, 'utf8'));
  assert.ok(isRecord(parsed) && Array.isArray(parsed.rows), 'the data file must list its rows');
  return parsed.rows.filter(isRecord);
}

const percent = (count: number, of: number) => Math.round((100 * count) / of);

test('the Word compatibility summary counts every rating in the data and leaves N/A out of its percentages', async () => {
  const rows = await sourceRows();
  assert.equal(compatibilitySummary.features, rows.length);
  assert.equal(compatibilitySummary.sections, new Set(rows.map((row) => row.section)).size);

  const pooled: unknown[] = [];
  for (const column of ratingColumns) {
    const values = rows.map((row) => row[column.key]);
    pooled.push(...values);
    const expected = tally(values);
    const actual = compatibilitySummary.columns[column.key];
    assert.deepEqual({ ...actual.counts }, expected.counts, column.label);
    assert.equal(actual.applicable, expected.applicable, column.label);
    assert.equal(actual.fullPercent, percent(expected.counts.Full, expected.applicable), column.label);
  }

  const expected = tally(pooled);
  const { overall } = compatibilitySummary;
  assert.deepEqual({ ...overall.counts }, expected.counts);
  assert.equal(overall.applicable, rows.length * ratingColumns.length - expected.counts['N/A']);
  assert.equal(overall.fullPercent, percent(expected.counts.Full, expected.applicable));
});

function countButtons(markup: string): { label: string; pressed: boolean; disabled: boolean }[] {
  return [...markup.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gsu)].map(([, attributes, content]) => ({
    label: content
      .replace(/<svg\b.*?<\/svg>/gsu, '')
      .replace(/<[^>]+>/gu, '')
      .replace(/\s+/gu, ' ')
      .trim(),
    pressed: /aria-pressed="true"/u.test(attributes),
    disabled: /\sdisabled(=|\s|$)/u.test(attributes),
  }));
}

test('each summary tile offers one filter per rating, pressed when the table filters on it and disabled when no feature has it', () => {
  const filters: Partial<Record<RatingKey, (typeof ratings)[number]>> = { api: 'Not yet' };
  const markup = renderToStaticMarkup(createElement(WordCompatibilitySummary, { filters, onToggle: () => {} }));
  const buttons = countButtons(markup);
  assert.equal(buttons.length, ratingColumns.length * ratings.length);

  const expected = ratingColumns.flatMap((column) =>
    ratings.map((rating) => {
      const total = compatibilitySummary.columns[column.key].counts[rating];
      return {
        label: `${total.toLocaleString('en-US')} ${rating}`,
        pressed: filters[column.key] === rating,
        disabled: total === 0,
      };
    }),
  );
  assert.deepEqual(buttons, expected);
  assert.equal(buttons.filter((button) => button.pressed).length, 1);
  assert.ok(markup.includes(`>${compatibilitySummary.overall.fullPercent}%</p>`));
  assert.ok(markup.includes('of Word feature ratings are Full</p>'));
  for (const column of ratingColumns) {
    assert.ok(markup.includes(`aria-label="Filter the table by ${column.label}"`), column.label);
    const { fullPercent } = compatibilitySummary.columns[column.key];
    assert.ok(markup.includes(`<strong>${fullPercent}%</strong><span>Full support</span>`), column.label);
  }
});

test('a count button names its count as a total over all features, because other table filters can narrow the result', () => {
  const filters: Partial<Record<RatingKey, (typeof ratings)[number]>> = { api: 'Not yet' };
  const markup = renderToStaticMarkup(createElement(WordCompatibilitySummary, { filters, onToggle: () => {} }));
  const titles = [...markup.matchAll(/<button\b[^>]*\stitle="([^"]*)"/gu)].map(([, title]) => title);
  assert.equal(titles.length, ratingColumns.length * ratings.length);

  const offered = ratingColumns.flatMap((column) =>
    ratings.filter(
      (rating) => compatibilitySummary.columns[column.key].counts[rating] > 0 && filters[column.key] !== rating,
    ),
  );
  const offers = titles.filter((title) => title.startsWith('Filter the table by '));
  assert.equal(offers.length, offered.length);
  for (const title of offers) {
    assert.match(
      title,
      new RegExp(`\\d of all ${compatibilitySummary.features} features have this rating\\.$`, 'u'),
      title,
    );
  }
});

test('a count the header filter pressed stays enabled when no feature has that rating, so the tile can clear it', () => {
  const empty = ratingColumns.flatMap((column) =>
    ratings
      .filter((rating) => compatibilitySummary.columns[column.key].counts[rating] === 0)
      .map((rating) => ({ column, rating })),
  );
  assert.ok(empty.length > 0, 'the data has at least one rating no feature holds in some column');

  for (const { column, rating } of empty) {
    const filters: Partial<Record<RatingKey, (typeof ratings)[number]>> = { [column.key]: rating };
    const markup = renderToStaticMarkup(createElement(WordCompatibilitySummary, { filters, onToggle: () => {} }));
    const pressed = countButtons(markup).filter((button) => button.pressed);
    assert.deepEqual(pressed, [{ label: `0 ${rating}`, pressed: true, disabled: false }], `${column.label}: ${rating}`);
    assert.ok(markup.includes(`title="Stop filtering ${column.label}"`), `${column.label}: ${rating}`);
  }
});

test('the Markdown copy of the Word compatibility page carries the same summary as the page', () => {
  const markdown = renderWordCompatibilityMarkdown();
  const { overall, features, sections } = compatibilitySummary;
  assert.ok(
    markdown.includes(
      `${overall.fullPercent}% of ratings are Full across ${features} Word features in ${sections} areas`,
    ),
  );
  assert.ok(markdown.includes(`| Rating column | ${ratings.join(' | ')} | Percent Full |`));
  const summaryRow = (label: string, summary: typeof overall) =>
    `| ${label} | ${ratings.map((rating) => summary.counts[rating]).join(' | ')} | ${summary.fullPercent}% |`;
  for (const column of ratingColumns) {
    const row = summaryRow(column.label, compatibilitySummary.columns[column.key]);
    assert.ok(markdown.includes(row), `missing summary row: ${row}`);
    assert.match(markdown, new RegExp(`^- \\*\\*${column.label}:\\*\\* \\S`, 'mu'));
  }
  assert.ok(markdown.includes(summaryRow('All ratings', overall)), 'missing the All ratings summary row');
  assert.ok(markdown.includes('[Document API](/document-api/reference)'));
});

test('Built-in UI is a Yes or No beside the notes and has no part in the summary', async () => {
  const rows = await sourceRows();
  assert.ok(!ratingColumns.some((column) => /built-in ui/iu.test(column.label)));

  const markup = renderToStaticMarkup(createElement(WordCompatibilitySummary, { filters: {}, onToggle: () => {} }));
  assert.ok(!/built-in ui/iu.test(markup.replace(/<a\b.*?<\/a>/gsu, '')));

  const markdown = renderWordCompatibilityMarkdown();
  for (const row of rows) {
    const answer = row.ui === 'Full' || row.ui === 'Partial' ? 'Yes' : 'No';
    const line = markdown.split('\n').find((candidate) => candidate.startsWith(`| ${String(row.feature)} |`));
    assert.ok(line?.endsWith(`| ${answer} |`), `${String(row.id)} should say ${answer}: ${line}`);
  }
  assert.ok(markdown.includes('| Notes | Built-in UI |'));
});

function tokens(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `missing rule ${selector}`);
  const block = css.slice(start, css.indexOf('}', start));
  return new Map(
    [...block.matchAll(/(--site-wordcompat-[\w-]+):\s*(#[0-9a-f]{6})/giu)].map(([, name, value]) => [name, value]),
  );
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5]
    .map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

test('counts printed on the summary bar clear the WCAG AA contrast floor in both themes', async () => {
  const css = await readFile(stylesUrl, 'utf8');
  const themes = [
    '.sd-wordcompat,\n.sd-wordcompat-dialog-backdrop',
    '.dark .sd-wordcompat,\n.dark .sd-wordcompat-dialog-backdrop',
  ];
  for (const selector of themes) {
    const values = tokens(css, selector);
    for (const rating of ['full', 'partial', 'none']) {
      const fill = values.get(`--site-wordcompat-${rating}-fill`);
      const text = values.get(`--site-wordcompat-${rating}-on-fill`);
      assert.ok(fill && text, `${selector} must set the ${rating} fill and its text colour`);
      const ratio = contrast(text, fill);
      assert.ok(ratio >= 4.5, `${rating} in ${selector.split(',')[0]}: ${text} on ${fill} is ${ratio.toFixed(2)}:1`);
    }
  }
});
