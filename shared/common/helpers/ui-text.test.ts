import { describe, expect, it } from 'bun:test';
import { createUiTranslator, interpolateUiText } from './ui-text';

const LABELS = { greeting: 'Hello', count: '{n} items' };
const portuguese = new Map([['area.greeting', 'Olá']]);
const lookup = (key: string) => portuguese.get(key);

describe('createUiTranslator', () => {
  it('uses English with no lang when the seam is absent', () => {
    const t = createUiTranslator('area', LABELS, undefined);
    expect(t.text('greeting')).toEqual({ text: 'Hello' });
    expect(t.string('count', { n: 3 })).toBe('3 items');
  });

  it('tags only translated text with the interface lang', () => {
    const t = createUiTranslator('area', LABELS, { locale: 'pt-BR', lang: 'pt-BR', lookup });
    expect(t.text('greeting')).toEqual({ text: 'Olá', lang: 'pt-BR' });
    expect(t.text('count', { n: 2 })).toEqual({ text: '2 items' });
  });

  it('tags its own English with the lang of an English interface locale', () => {
    const t = createUiTranslator('area', LABELS, { locale: 'en', lang: 'en-US', lookup: () => undefined });
    expect(t.text('greeting')).toEqual({ text: 'Hello', lang: 'en-US' });
    expect(t.text('count', { n: 2 })).toEqual({ text: '2 items', lang: 'en-US' });
  });

  it('adds no lang when no locale was configured', () => {
    expect(createUiTranslator('area', LABELS, { locale: 'en', lookup }).text('greeting')).toEqual({ text: 'Olá' });
  });
});

describe('interpolateUiText', () => {
  it('fills known placeholders and keeps unknown ones', () => {
    expect(interpolateUiText('{a} and {b}', { a: 1 })).toBe('1 and {b}');
  });

  it('chooses the English plural form', () => {
    const template = '{count, plural, one {Indented # item} other {Indented # items}}';
    expect([1, 2, 5].map((count) => interpolateUiText(template, { count }))).toEqual([
      'Indented 1 item',
      'Indented 2 items',
      'Indented 5 items',
    ]);
  });
});

describe('createUiTranslator plurals', () => {
  const PLURAL_LABELS = { columns: 'Restore {columns, plural, one {# column} other {# columns}}' };

  it('formats its own English with English plural rules', () => {
    const t = createUiTranslator('area', PLURAL_LABELS, undefined);
    expect(t.string('columns', { columns: 0 })).toBe('Restore 0 columns');
    expect(t.string('columns', { columns: 1 })).toBe('Restore 1 column');
    expect(t.string('columns', { columns: 3 })).toBe('Restore 3 columns');
  });

  it('passes the count to the translated lookup', () => {
    const seen: unknown[] = [];
    const t = createUiTranslator('area', PLURAL_LABELS, {
      locale: 'pt-BR',
      lookup: (key, params) => {
        seen.push([key, params]);
        return `${params?.columns} colunas`;
      },
    });
    expect(t.string('columns', { columns: 3 })).toBe('3 colunas');
    expect(seen).toEqual([['area.columns', { columns: 3 }]]);
  });
});
