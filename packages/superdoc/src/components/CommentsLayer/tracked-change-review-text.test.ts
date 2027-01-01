import { describe, expect, it } from 'vite-plus/test';
import {
  TRACKED_CHANGE_LIST_LABELS,
  TRACKED_CHANGE_ROW_LABELS,
  trackedChangeLabel,
  type TrackedChangeLabelCode,
  type TrackedChangeLabelMessage,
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

const MEASUREMENT_CODES: ReadonlySet<string> = new Set(['pointsValue', 'inchesValue', 'fontSizeValue']);

const MEASURED_LABELS: ReadonlyArray<readonly [string, TrackedChangeLabelMessage]> = [
  [
    'space before 0.5 pt',
    trackedChangeLabel('spaceBefore', { value: '0.5 pt' }, { value: { code: 'pointsValue', value: 0.5 } }),
  ],
  [
    'left indent 0.5 in',
    trackedChangeLabel('indentLeft', { value: '0.5"' }, { value: { code: 'inchesValue', value: 0.5 } }),
  ],
  [
    'line spacing exactly 10.5 pt',
    trackedChangeLabel('lineSpacing', {
      value: trackedChangeLabel(
        'lineSpacingExactly',
        { value: '10.5 pt' },
        { value: { code: 'pointsValue', value: 10.5 } },
      ),
    }),
  ],
  [
    'line spacing 1.15 lines',
    trackedChangeLabel('lineSpacing', { value: trackedChangeLabel('lineSpacingLines', { count: 1.15 }) }),
  ],
  [
    'font size 10.5 pt',
    trackedChangeLabel('formatFont', {
      details: trackedChangeLabel(
        'formattingDetail',
        { detail: '10.5pt' },
        { detail: { code: 'fontSizeValue', value: 10.5 } },
      ),
    }),
  ],
  [
    'space after 1440 pt',
    trackedChangeLabel('spaceAfter', { value: '1440 pt' }, { value: { code: 'pointsValue', value: 1440 } }),
  ],
];

function withoutNumbers(message: TrackedChangeLabelMessage): TrackedChangeLabelMessage {
  const params = Object.fromEntries(
    Object.entries(message.params ?? {}).map(([name, param]) => [
      name,
      typeof param === 'object' && 'code' in param ? withoutNumbers(param) : param,
    ]),
  );
  return trackedChangeLabel(message.code, params);
}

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
        const message = MEASUREMENT_CODES.has(code)
          ? trackedChangeLabel(code, { value: 1234.5 })
          : trackedChangeLabel(code, sampleParams(english));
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

  it('records measured labels with numbers in the format of each bundled language', async () => {
    const lines = MEASURED_LABELS.flatMap(([name, message]) => [
      name,
      ...BUNDLED_LOCALES.map(
        ({ name: locale, i18n }) => `  ${localeLabel(locale)}${trackedChangeLabelText(i18n, message, null)?.text}`,
      ),
    ]);
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(
      './__snapshots__/tracked-change-review-text/measured.txt',
    );
  });

  it('formats measured numbers with the regional locale the interface resolved', async () => {
    const spain = await loadSuperDocI18n({ locale: 'es' });
    const mexico = await loadSuperDocI18n({ locale: 'es-MX' });
    const [, spaceBefore] = MEASURED_LABELS[0] ?? [];
    expect(trackedChangeLabelText(spain, spaceBefore, null)?.text).toBe('Espacio Antes: 0,5 pto');
    expect(trackedChangeLabelText(mexico, spaceBefore, null)?.text).toBe('Espacio Antes: 0.5 pto');
    if (!spaceBefore) throw new Error('Missing the space-before sample');
    const oneRow = trackedChangeLabel('formatted', {
      details: trackedChangeLabel('formattingList', {
        first: spaceBefore,
        rest: trackedChangeLabel('lineSpacing', { value: trackedChangeLabel('lineSpacingLines', { count: 1.15 }) }),
      }),
    });
    expect(trackedChangeLabelText(spain, oneRow, null)?.text).toBe(
      'Con formato: Espacio Antes: 0,5 pto, Interlineado: 1,15 líneas',
    );
    expect(trackedChangeLabelText(mexico, oneRow, null)?.text).toBe(
      'Con formato: Espacio Antes: 0.5 pto, Interlineado: 1.15 líneas',
    );
  });

  it('keeps the English number string when the engine sends no numbers or the interface ignores them', () => {
    for (const [name, message] of MEASURED_LABELS) {
      const olderEngine = withoutNumbers(message);
      const olderInterface = trackedChangeLabelText({ ...PORTUGUESE, formatNumber: () => 'unused' }, olderEngine, null);
      expect(olderInterface?.text, name).not.toContain('unused');
      expect(JSON.parse(JSON.stringify(message)).numbers ?? null, name).toEqual(message.numbers ?? null);
    }
    const [, spaceBefore] = MEASURED_LABELS[0] ?? [];
    if (!spaceBefore) throw new Error('Missing the space-before sample');
    expect(trackedChangeLabelText(PORTUGUESE, withoutNumbers(spaceBefore), null)?.text).toBe('Espaço antes: 0.5 pt');
    expect(trackedChangeLabelText(PORTUGUESE, spaceBefore, null)?.text).toBe('Espaço antes: 0,5 pt');
  });

  it('translates engine-generated captions the worker codes, and an older interface falls back to the English label', () => {
    const splitTable = trackedChangeLabel('formatDetails', { details: trackedChangeLabel('splitTable') });
    const addedParagraph = trackedChangeLabel('addedParagraph');
    expect(trackedChangeLabelText(PORTUGUESE, splitTable, 'Format: Split table')).toEqual({
      text: 'Formatado: Tabela dividida',
    });
    expect(trackedChangeLabelText(PORTUGUESE, addedParagraph, 'Added paragraph')).toEqual({
      text: 'Parágrafo inserido',
    });
    const olderInterface = {
      ...PORTUGUESE,
      lookup: (key: string, params?: Readonly<Record<string, string | number>>) =>
        key === 'trackChanges.addedParagraph' ? undefined : PORTUGUESE.lookup(key, params),
    };
    expect(trackedChangeLabelText(olderInterface, addedParagraph, 'Added paragraph')).toEqual({
      text: 'Added paragraph',
    });
  });

  it('lets translations replace a tracked-change label', async () => {
    const custom = await loadSuperDocI18n({ translations: { en: { 'trackChanges.addedRow': 'New row' } } });
    expect(trackedChangeLabelText(custom, trackedChangeLabel('addedRow'), 'Added row')?.text).toBe('New row');
  });
});
