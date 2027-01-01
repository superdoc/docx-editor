import { toolbarIcons } from './toolbarIcons.js';
import type { SuperDocTranslate } from '../../../core/i18n/create-i18n.js';

export const bulletStyleButtons = [
  { key: 'disc', icon: toolbarIcons.bulletListDisc, ariaLabelKey: 'toolbar.bulletDisc' },
  { key: 'circle', icon: toolbarIcons.bulletListCircle, ariaLabelKey: 'toolbar.bulletCircle' },
  { key: 'square', icon: toolbarIcons.bulletListSquare, ariaLabelKey: 'toolbar.bulletSquare' },
] as const;

export function localizedBulletStyleButtons(t: SuperDocTranslate) {
  return bulletStyleButtons.map(({ key, icon, ariaLabelKey }) => ({ key, icon, ariaLabel: t(ariaLabelKey) }));
}

export const numberedStyleButtons = [
  { key: 'decimal', icon: toolbarIcons.numberedListDecimal, ariaLabel: '1. 2. 3.' },
  { key: 'decimal-paren', icon: toolbarIcons.numberedListDecimalParen, ariaLabel: '1) 2) 3)' },
  { key: 'upper-roman', icon: toolbarIcons.numberedListUpperRoman, ariaLabel: 'I. II. III.' },
  { key: 'lower-roman', icon: toolbarIcons.numberedListLowerRoman, ariaLabel: 'i. ii. iii.' },
  { key: 'upper-alpha', icon: toolbarIcons.numberedListUpperAlpha, ariaLabel: 'A. B. C.' },
  { key: 'upper-alpha-paren', icon: toolbarIcons.numberedListUpperAlphaParen, ariaLabel: 'A) B) C)' },
  { key: 'lower-alpha', icon: toolbarIcons.numberedListLowerAlpha, ariaLabel: 'a. b. c.' },
  { key: 'lower-alpha-paren', icon: toolbarIcons.numberedListLowerAlphaParen, ariaLabel: 'a) b) c)' },
];
