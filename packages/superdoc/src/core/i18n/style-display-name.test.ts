import { describe, expect, it } from 'vite-plus/test';
import { ENGLISH_I18N, loadSuperDocI18n } from './create-i18n.js';
import { styles } from '@superdoc/common/ui-strings/styles';
import { styleDisplayName } from './style-display-name.js';

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });

const STORED_WORD_NAMES = [
  'Normal',
  'No Spacing',
  'heading 1',
  'heading 2',
  'heading 3',
  'heading 4',
  'heading 5',
  'heading 6',
  'heading 7',
  'heading 8',
  'heading 9',
  'Title',
  'Subtitle',
  'Subtle Emphasis',
  'Emphasis',
  'Intense Emphasis',
  'Strong',
  'Quote',
  'Intense Quote',
  'Subtle Reference',
  'Intense Reference',
  'Book Title',
  'List Paragraph',
  'caption',
  'TOC Heading',
  'toc 1',
  'toc 2',
  'toc 3',
  'toc 4',
  'toc 5',
  'toc 6',
  'toc 7',
  'toc 8',
  'toc 9',
  'header',
  'footer',
  'Hyperlink',
  'FollowedHyperlink',
  'footnote text',
  'footnote reference',
  'endnote text',
  'endnote reference',
  'annotation text',
  'annotation reference',
  'Default Paragraph Font',
  'Normal Table',
  'Table Grid',
  'Bibliography',
  'Body Text',
  'Plain Text',
  'Block Text',
  'List Bullet',
  'List Number',
  'page number',
  'line number',
  'table of figures',
  'index heading',
  'macro',
];

describe('styleDisplayName', () => {
  it('records the display name of every built-in style Word stores, in English and pt-BR', async () => {
    const lines = STORED_WORD_NAMES.flatMap((name) => [
      `stored "${name}"`,
      `  en:    ${styleDisplayName({ name }, ENGLISH_I18N.t)}`,
      `  pt-BR: ${styleDisplayName({ name }, portuguese.t)}`,
    ]);
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/style-display-names.txt');
  });

  it('matches the stored built-in name in any letter case', () => {
    expect(styleDisplayName({ name: 'Heading 1' }, portuguese.t)).toBe('Título 1');
    expect(styleDisplayName({ name: 'HEADING 1' }, ENGLISH_I18N.t)).toBe('Heading 1');
  });

  it('keeps custom style names as stored in every language', () => {
    for (const t of [ENGLISH_I18N.t, portuguese.t]) {
      expect(styleDisplayName({ id: 'ContractClause', name: 'Contract clause' }, t)).toBe('Contract clause');
      expect(styleDisplayName({ id: 'Heading1Custom', name: 'heading 1 custom' }, t)).toBe('heading 1 custom');
      expect(styleDisplayName({ id: 'OnlyId' }, t)).toBe('OnlyId');
      expect(styleDisplayName({}, t)).toBe('');
    }
  });

  it('keeps custom styles named like a built-in display label that Word stores under another name', () => {
    for (const t of [ENGLISH_I18N.t, portuguese.t]) {
      expect(styleDisplayName({ id: 'ReviewerNote', name: 'Comment Text' }, t)).toBe('Comment Text');
      expect(styleDisplayName({ id: 'ReviewerRef', name: 'Comment Reference' }, t)).toBe('Comment Reference');
      expect(styleDisplayName({ id: 'MacroCustom', name: 'Macro Text' }, t)).toBe('Macro Text');
    }
    expect(styleDisplayName({ id: 'CommentText', name: 'annotation text' }, portuguese.t)).toBe('Texto de comentário');
  });

  it('identifies a built-in by its stored name, not its style id', () => {
    expect(styleDisplayName({ id: 'Heading1' }, portuguese.t)).toBe('Heading1');
    expect(styleDisplayName({ id: 'Custom1', name: 'heading 2' }, portuguese.t)).toBe('Título 2');
  });

  it('lets translations rename a built-in style', async () => {
    const i18n = await loadSuperDocI18n({
      locale: 'pt-BR',
      translations: { 'pt-BR': { 'styles.heading1': 'Capítulo' } },
    });
    expect(styleDisplayName({ name: 'heading 1' }, i18n.t)).toBe('Capítulo');
    expect(styleDisplayName({ name: 'heading 2' }, i18n.t)).toBe('Título 2');
  });

  it('reaches every built-in style label from a stored Word name', () => {
    const reached = new Set(STORED_WORD_NAMES.map((name) => styleDisplayName({ name }, ENGLISH_I18N.t)));
    expect([...reached].sort()).toEqual(Object.values(styles).sort());
  });
});
