import { describe, expect, it } from 'vite-plus/test';
import {
  TRACKED_CHANGE_LIST_LABELS,
  TRACKED_CHANGE_ROW_LABELS,
  trackedChangeLabel,
  type TrackedChangeLabelCode,
  type TrackedChangeLabelParam,
} from '@superdoc/contracts';
import { ENGLISH_I18N, loadSuperDocI18n } from '../../core/i18n/create-i18n.js';
import { trackChanges as englishTrackChanges } from '@superdoc/common/ui-strings/trackChanges';
import { trackedChangeCardSummary, trackedChangeLabelText } from './tracked-change-review-text.js';
import { loadBundledLocales, localeLabel } from '../../test-support/bundled-locales.js';

const PORTUGUESE = await loadSuperDocI18n({ locale: 'pt-BR' });
const BUNDLED_LOCALES = await loadBundledLocales();

const CARDS = [
  { trackedChangeDisplayType: 'hyperlinkAdded', trackedChangeText: 'site' },
  { trackedChangeDisplayType: 'hyperlinkModified', trackedChangeText: 'site' },
  { trackedChangeDisplayType: 'paragraphSplit' },
  { trackedChangeDisplayType: 'tableInsert' },
  { trackedChangeDisplayType: 'tableDelete' },
  { trackedChangeType: 'trackFormat', trackedChangeText: 'bold' },
  { trackedChangeType: 'both', deletedText: 'old', trackedChangeText: 'new' },
  { deletedText: '\n' },
  { trackedChangeText: '\n' },
  { deletedText: 'gone' },
  { trackedChangeText: 'here' },
];

function describeParts(parts: ReturnType<typeof trackedChangeCardSummary>): string {
  if (!parts) return '(no summary)';
  return parts
    .map((part) =>
      part.documentText ? `${JSON.stringify(part.text)} (document text, ${part.className})` : JSON.stringify(part.text),
    )
    .join(' + ');
}

const SAMPLE_PARAMS: Readonly<Record<string, TrackedChangeLabelParam>> = {
  count: 3,
  start: 2,
  marks: '¶',
  move: trackedChangeLabel('movedUp'),
  text: { excerpt: 'Oi' },
  from: trackedChangeLabel('listStyleNumbers'),
  to: trackedChangeLabel('listStyleBullets'),
  details: trackedChangeLabel('formatFontColor', { color: trackedChangeLabel('colorRed') }),
  first: trackedChangeLabel('formatBold'),
  rest: trackedChangeLabel('formatItalic'),
  detail: 'vertAlign superscript',
  font: 'Arial',
  style: 'double',
  color: trackedChangeLabel('colorBlue'),
  value: '12 pt',
};

function isLabelCode(code: string): code is TrackedChangeLabelCode {
  return code in TRACKED_CHANGE_ROW_LABELS || code in TRACKED_CHANGE_LIST_LABELS;
}

function sampleParams(template: string): Record<string, TrackedChangeLabelParam> {
  return Object.fromEntries(
    [...template.matchAll(/\{(\w+)[},]/g)].flatMap(([, name]) => {
      const value = name ? SAMPLE_PARAMS[name] : undefined;
      return name && value !== undefined ? [[name, value]] : [];
    }),
  );
}

describe('tracked-change review text', () => {
  it('keeps the English catalog equal to the labels the engine writes', () => {
    for (const [code, english] of Object.entries({ ...TRACKED_CHANGE_ROW_LABELS, ...TRACKED_CHANGE_LIST_LABELS })) {
      expect(Reflect.get(englishTrackChanges, code), code).toBe(english);
    }
  });

  it('records every card summary in every bundled language, marking document text', async () => {
    const lines = CARDS.flatMap((card) => [
      `card ${JSON.stringify(card)}`,
      ...BUNDLED_LOCALES.map(
        ({ name, i18n }) => `  ${localeLabel(name)}${describeParts(trackedChangeCardSummary(i18n, card))}`,
      ),
    ]);
    lines.push('card {}', `  ${localeLabel('en')}${describeParts(trackedChangeCardSummary(ENGLISH_I18N, {}))}`);
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/tracked-change-review-text/cards.txt');
  });

  it('records every coded label in every bundled language', async () => {
    const lines = Object.entries({ ...TRACKED_CHANGE_ROW_LABELS, ...TRACKED_CHANGE_LIST_LABELS }).flatMap(
      ([code, english]) => {
        if (!isLabelCode(code)) return [`${code}: not a label code`];
        const message = trackedChangeLabel(code, sampleParams(english));
        const describe = (i18n: typeof PORTUGUESE) => {
          const text = trackedChangeLabelText(i18n, message, null);
          return `${text?.text ?? '(none)'}${text?.documentText ? ' (document text)' : ''}`;
        };
        return [
          `${code} ${JSON.stringify(message.params ?? {})}`,
          ...BUNDLED_LOCALES.map(({ name, i18n }) => `  ${localeLabel(name)}${describe(i18n)}`),
        ];
      },
    );
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/tracked-change-review-text/labels.txt');
  });

  it('translates coded labels, keeps uncoded labels as written, and marks labels quoting the document', () => {
    expect(trackedChangeLabelText(ENGLISH_I18N, trackedChangeLabel('addedRow'), 'Added row')).toEqual({
      text: 'Added row',
    });
    expect(trackedChangeLabelText(PORTUGUESE, trackedChangeLabel('addedRow'), 'Added row')).toEqual({
      text: 'Linha inserida',
    });
    expect(trackedChangeLabelText(PORTUGUESE, null, 'Formatted: Font color: Red')).toEqual({
      text: 'Formatted: Font color: Red',
    });
    const moved = trackedChangeLabel('movedWithText', { move: trackedChangeLabel('movedUp'), text: { excerpt: 'Oi' } });
    expect(trackedChangeLabelText(PORTUGUESE, moved, 'Moved up: Oi')).toEqual({
      text: 'Movido para cima: Oi',
      documentText: true,
    });
    expect(trackedChangeLabelText(PORTUGUESE, null, null)).toBeNull();
    expect(trackedChangeLabelText(PORTUGUESE, { code: 'addedRow', params: { extra: 1 } }, 'Added row')?.text).toBe(
      'Linha inserida',
    );
  });

  it('lets translations replace a tracked-change label', async () => {
    const custom = await loadSuperDocI18n({ translations: { en: { 'trackChanges.addedRow': 'New row' } } });
    expect(trackedChangeLabelText(custom, trackedChangeLabel('addedRow'), 'Added row')?.text).toBe('New row');
  });
});
