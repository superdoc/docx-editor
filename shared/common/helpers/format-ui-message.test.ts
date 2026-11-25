import { describe, expect, it } from 'bun:test';
import { formatUiMessage, parseUiMessage } from './format-ui-message';

const ITEMS = '{count, plural, one {Added # item to {list}} other {Added # items to {list}}}';

describe('formatUiMessage', () => {
  it('fills named placeholders and keeps unknown ones', () => {
    expect(formatUiMessage('{a} and {b}', { a: 1 }, 'en')).toBe('1 and {b}');
    expect(formatUiMessage('{first}, {rest}', { first: 'A', rest: 'B' }, 'en')).toBe('A, B');
    expect(formatUiMessage('Hello', undefined, 'en')).toBe('Hello');
  });

  it('keeps braces that are not placeholders as text', () => {
    expect(formatUiMessage('{not a name} {}', {}, 'en')).toBe('{not a name} {}');
    expect(formatUiMessage('CONFIDENTIAL {INTERNAL USE}', {}, 'en')).toBe('CONFIDENTIAL {INTERNAL USE}');
    expect(formatUiMessage('Done}', {}, 'en')).toBe('Done}');
    expect(formatUiMessage('{count, plural, other {# items}}}', { count: 2 }, 'en')).toBe('2 items}');
    const scoped = '{count, plural, one {# reply} other {# replies {INTERNAL USE}}}';
    expect(formatUiMessage(scoped, { count: 1 }, 'en')).toBe('1 reply');
    expect(formatUiMessage(scoped, { count: 2 }, 'en')).toBe('2 replies {INTERNAL USE}');
    expect(parseUiMessage('{count, plural, other {# {open}')).toBeInstanceOf(Error);
    expect(formatUiMessage('# of #', {}, 'en')).toBe('# of #');
  });

  it('chooses the English plural form and writes the number for #', () => {
    expect(formatUiMessage(ITEMS, { count: 1, list: 'a list' }, 'en')).toBe('Added 1 item to a list');
    expect(formatUiMessage(ITEMS, { count: 2, list: 'a list' }, 'en')).toBe('Added 2 items to a list');
    expect(formatUiMessage(ITEMS, { count: 1200, list: 'a list' }, 'en')).toBe('Added 1,200 items to a list');
  });

  it('uses the plural rules and digits of the locale', () => {
    const message = '{count, plural, one {# item} other {# itens}}';
    expect(formatUiMessage(message, { count: 0 }, 'pt-BR')).toBe('0 item');
    expect(formatUiMessage(message, { count: 1 }, 'pt-BR')).toBe('1 item');
    expect(formatUiMessage(message, { count: 5 }, 'pt-BR')).toBe('5 itens');
    expect(formatUiMessage(message, { count: 1200 }, 'pt-BR')).toBe('1.200 itens');
  });

  it("selects Hebrew's two form", () => {
    const message = '{count, plural, one {פריט אחד} two {שני פריטים} other {# פריטים}}';
    expect(formatUiMessage(message, { count: 1 }, 'he')).toBe('פריט אחד');
    expect(formatUiMessage(message, { count: 2 }, 'he')).toBe('שני פריטים');
    expect(formatUiMessage(message, { count: 5 }, 'he')).toBe('5 פריטים');
  });

  it('selects few and many where the language has them', () => {
    const message = '{count, plural, one {# элемент} few {# элемента} many {# элементов} other {# элемента}}';
    expect([1, 2, 5, 21].map((count) => formatUiMessage(message, { count }, 'ru'))).toEqual([
      '1 элемент',
      '2 элемента',
      '5 элементов',
      '21 элемент',
    ]);
  });

  it('prefers an exact match over the plural category', () => {
    const message = '{count, plural, =0 {No replies} one {# reply} other {# replies}}';
    expect(formatUiMessage(message, { count: 0 }, 'en')).toBe('No replies');
    expect(formatUiMessage(message, { count: 1 }, 'en')).toBe('1 reply');
    expect(formatUiMessage(message, { count: 3 }, 'en')).toBe('3 replies');
  });

  it('matches exact selectors by numeric value, including decimals', () => {
    const message = '{count, plural, =1.5 {one and a half lines} =02 {two lines} other {# lines}}';
    expect(formatUiMessage(message, { count: '1.5' }, 'en')).toBe('one and a half lines');
    expect(formatUiMessage(message, { count: 2 }, 'en')).toBe('two lines');
    expect(formatUiMessage(message, { count: 1.15 }, 'en')).toBe('1.15 lines');
  });

  it('reads a numeric string count and writes # with the inner count in a nested plural', () => {
    const message = '{a, plural, other {# rows, {b, plural, one {# column} other {# columns}}}}';
    expect(formatUiMessage(message, { a: '3', b: 1 }, 'en')).toBe('3 rows, 1 column');
  });

  it('leaves the plural source when its count is missing or not a number', () => {
    const message = 'Saw {count, plural, one {# item} other {# items}}';
    expect(formatUiMessage(message, {}, 'en')).toBe(message);
    expect(formatUiMessage(message, { count: 'many' }, 'en')).toBe(message);
  });

  it('returns a malformed template unchanged', () => {
    expect(formatUiMessage('{count, plural, one {# item}}', { count: 2 }, 'en')).toBe('{count, plural, one {# item}}');
  });
});

describe('parseUiMessage', () => {
  it.each([
    ['{count, plural, one {# item}}', '{count, plural} needs an "other" form'],
    ['{count, plural, other {# items', 'Unclosed "other" form'],
    ['{count, plural, other {# items}', 'Invalid {count, plural} syntax'],
    ['{count, select, other {x}}', '{count, select} is not supported; use plural'],
    ['{count, plural other {x}}', 'Invalid {count, plural} syntax'],
    ['{count, plural', 'Invalid {count, plural} syntax'],
    ['{count, plural}', 'Invalid {count, plural} syntax'],
    ['{count,}', '{count, } is not supported; use plural'],
    ['{count, plural, =1 {a} =01 {b} other {c}}', 'has two "=1" forms'],
    ['{count, plural, several {x} other {y}}', 'Invalid {count, plural} syntax'],
    ['{count, plural, one {x} one {y} other {z}}', 'has two "one" forms'],
    ['{count, plural, one x other {y}}', 'Invalid {count, plural} syntax'],
  ])('rejects %s', (template, reason) => {
    const parsed = parseUiMessage(template);
    expect(parsed).toBeInstanceOf(Error);
    expect(parsed instanceof Error ? parsed.message : '').toContain(reason);
  });

  it('parses each template once', () => {
    const template = '{count, plural, one {# cached} other {# cached}}';
    expect(parseUiMessage(template)).toBe(parseUiMessage(template));
  });

  it('keeps a bounded number of parsed templates', () => {
    const first = parseUiMessage('first {count, plural, other {#}}');
    for (let index = 0; index < 5000; index += 1) parseUiMessage(`label ${index}`);
    expect(parseUiMessage('first {count, plural, other {#}}')).not.toBe(first);
  });

  it('selects plural forms in the message language and formats # in the number locale', () => {
    const lines = '{count, plural, one {# linha} other {# linhas}}';
    expect(formatUiMessage(lines, { count: 1.15 }, 'pt-BR')).toBe('1,15 linha');
    expect(formatUiMessage(lines, { count: 1.15 }, 'pt-BR', 'en-US')).toBe('1.15 linha');
    expect(formatUiMessage('{count, plural, one {# line} other {# lines}}', { count: 1.5 }, 'en', 'de-DE')).toBe(
      '1,5 lines',
    );
  });

  it('reads arguments, plural branches and # into parts', () => {
    expect(parseUiMessage('{n} {count, plural, =1 {#} other {# {n}}}')).toEqual([
      { kind: 'argument', name: 'n' },
      { kind: 'text', text: ' ' },
      {
        kind: 'plural',
        name: 'count',
        source: '{count, plural, =1 {#} other {# {n}}}',
        branches: new Map([
          ['=1', [{ kind: 'count' }]],
          ['other', [{ kind: 'count' }, { kind: 'text', text: ' ' }, { kind: 'argument', name: 'n' }]],
        ]),
      },
    ]);
  });
});
