import type { NeutralTextDirection } from '@superdoc/contracts';

const STRONG_RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

const ANY_LETTER = /\p{L}/u;

const ANY_NUMBER = /\p{N}/u;

export function lineHasComplexBidiContent(text: string): boolean {
  for (const char of text) {
    if (ANY_NUMBER.test(char)) return true;
    if (ANY_LETTER.test(char) && !STRONG_RTL_CHAR.test(char)) return true;
  }
  return false;
}

export function logicalAdvanceToContainerX(
  direction: NeutralTextDirection,
  contentLeft: number,
  contentWidth: number,
  advance: number,
): number {
  return direction === 'rtl' ? contentLeft + contentWidth - advance : contentLeft + advance;
}

export function containerXToLogicalAdvance(
  direction: NeutralTextDirection,
  contentLeft: number,
  contentWidth: number,
  containerX: number,
): number {
  const fromContentLeft = containerX - contentLeft;
  const advance = direction === 'rtl' ? contentWidth - fromContentLeft : fromContentLeft;
  if (!Number.isFinite(advance)) return 0;
  return Math.max(0, Math.min(contentWidth, advance));
}
