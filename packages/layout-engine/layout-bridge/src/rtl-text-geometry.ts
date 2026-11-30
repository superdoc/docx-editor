import type { NeutralTextDirection } from '@superdoc/contracts';

const STRONG_RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

const ANY_LETTER = /\p{L}/u;

const ANY_NUMBER = /\p{N}/u;

/**
 * Whether a measured line's visible text mixes content that breaks the
 * single-level RTL reverse mapping.
 *
 * Returns `true` (→ caller fails closed with `unsupported-complex-bidi`) when
 * the text contains either:
 *   - any Unicode number (a weak-direction numeric run that the UBA can render
 *     as a contiguous number, not where a pure reverse would place it), or
 *   - a strong-LTR letter (any Unicode letter outside the strong-RTL ranges).
 *
 * Pure Hebrew/Arabic text with neutral punctuation, spaces, and RTL marks
 * returns `false` and is safe to mirror. Conservative by design: when in doubt
 * the caller fails closed rather than emit a mirrored-twice caret.
 */
export function lineHasComplexBidiContent(text: string): boolean {
  for (const char of text) {
    if (ANY_NUMBER.test(char)) return true;
    if (ANY_LETTER.test(char) && !STRONG_RTL_CHAR.test(char)) return true;
  }
  return false;
}

/**
 * Container-space x for a logical advance (px measured from the logical line
 * start, as returned by `measureCharacterX(..., 'left')`).
 *
 * LTR: `contentLeft + advance`. RTL: mirrored about the content box so the
 * logical start sits at the visual right edge.
 */
export function logicalAdvanceToContainerX(
  direction: NeutralTextDirection,
  contentLeft: number,
  contentWidth: number,
  advance: number,
): number {
  return direction === 'rtl' ? contentLeft + contentWidth - advance : contentLeft + advance;
}

/**
 * Logical advance (px from the logical line start, clamped to
 * `[0, contentWidth]`) for a container-space x.
 *
 * The exact inverse of {@link logicalAdvanceToContainerX}: feed the result to
 * `findCharacterAtX(..., 'left')` to recover the logical character offset for
 * either direction. For RTL the visual-left edge maps to the logical end and the
 * visual-right edge maps to the logical start.
 */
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
