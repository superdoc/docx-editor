import { describe, expect, it } from 'vite-plus/test';
import { parseUiMessage } from '@superdoc/common/helpers/format-ui-message';
import { PSEUDO_STRINGS, findUnlocalizedText, isUnlocalized, pseudoLocalize } from './pseudo-locale.js';

describe('pseudoLocalize', () => {
  it('rewrites letters, keeps placeholders and ICU arguments, and lengthens by about 40%', () => {
    expect(pseudoLocalize('Save')).toBe('⟦Šàṽé··⟧');
    expect(pseudoLocalize('{current} of {total}')).toBe('⟦{current} öƒ {total}·⟧');
    expect(pseudoLocalize('{count, plural, one {# row} other {# rows}}')).toBe(
      '⟦{count, plural, one {# ŕöŵ} other {# ŕöŵš}}···⟧',
    );
  });

  it('keeps every catalog string a valid message', () => {
    const malformed = Object.entries(PSEUDO_STRINGS).flatMap(([key, text]) => {
      const message = parseUiMessage(text);
      return message instanceof Error ? [`${key}: ${message.message}`] : [];
    });
    expect(malformed).toEqual([]);
  });
});

describe('isUnlocalized', () => {
  it('accepts pseudo text, numbers, punctuation and allowlisted text', () => {
    expect(isUnlocalized(pseudoLocalize('Save'))).toBe(false);
    expect(isUnlocalized(`${pseudoLocalize('Width: {value}').replace('{value}', '2.5 cm')}`)).toBe(false);
    expect(isUnlocalized('12:30 · 1.5 — %')).toBe(false);
    expect(isUnlocalized(`⟦Ļàƀéļ ⟦Ïññéŕ⟧⟧`)).toBe(false);
    expect(isUnlocalized('Ctrl+Alt+Shift+P')).toBe(false);
  });

  it('flags readable text outside pseudo text, including ordinary brackets', () => {
    expect(isUnlocalized('Save')).toBe(true);
    expect(isUnlocalized('[Read-only]')).toBe(true);
    expect(isUnlocalized(`${pseudoLocalize('Save')} [Read-only]`)).toBe(true);
    expect(isUnlocalized(`${pseudoLocalize('Save')} now`)).toBe(true);
  });
});

describe('findUnlocalizedText', () => {
  it('names the element and attribute and skips document text', () => {
    const root = document.createElement('div');
    root.innerHTML = [
      `<button class="save" title="Save file">${pseudoLocalize('Save')}</button>`,
      '<p lang=""><span>Document words</span></p>',
      '<svg><text>Icon label</text></svg>',
    ].join('');
    expect(findUnlocalizedText(root)).toEqual(['button.save title="Save file"']);
  });
});
