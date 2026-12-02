import type { ResolvedPaintItem, ResolvedFragmentItem } from '@superdoc/contracts';
import { hashParagraphBorders } from '../../paragraph-hash-utils.js';

/**
 * Per-fragment rendering info for between-border groups.
 *
 * - showBetweenBorder: replace bottom border with the between definition
 * - suppressTopBorder: hide this fragment's top border (covered by previous fragment's extension)
 * - gapBelow: px to extend the border layer downward into the paragraph-spacing gap
 */
export type BetweenBorderInfo = {
  showBetweenBorder: boolean;
  suppressTopBorder: boolean;
  suppressBottomBorder: boolean;
  gapBelow: number;
};

const isBetweenBorderNone = (borders: ResolvedFragmentItem['paragraphBorders']): boolean => {
  if (!borders?.between) return true;
  return borders.between.style === 'none';
};

function isResolvedFragmentWithBorders(
  item: ResolvedPaintItem | undefined,
): item is ResolvedFragmentItem & { paragraphBorders: NonNullable<ResolvedFragmentItem['paragraphBorders']> } {
  return (
    item !== undefined && item.kind === 'fragment' && 'paragraphBorders' in item && item.paragraphBorders !== undefined
  );
}

/**
 * Pre-computes per-fragment between-border rendering info for a page.
 *
 * Two fragments (i, i+1) form a border group pair when:
 * 1. Both are para fragments (not table/image/drawing)
 * 2. Neither is a page-split continuation
 * 3. They represent different logical paragraphs
 * 4. Both have border definitions
 * 5. Their full border definitions match (same border group)
 *
 * Per ECMA-376 §17.3.1.5: grouping occurs when all border properties are
 * identical. A `between` border is NOT required — when absent, the group
 * is rendered as a single box without a separator line.
 *
 * For each pair, the first fragment gets:
 * - showBetweenBorder: true — bottom border replaced with between definition
 * - gapBelow: px distance to extend border layer into spacing gap
 *
 * The second fragment gets:
 * - suppressTopBorder: true — the previous fragment's extension covers the boundary
 *
 * Middle fragments in a chain of 3+ get both flags.
 */
export const computeBetweenBorderFlags = (
  resolvedItems: readonly ResolvedPaintItem[],
): Map<number, BetweenBorderInfo> => {
  const pairFlags = new Set<number>();
  const noBetweenPairs = new Set<number>();

  for (let i = 0; i < resolvedItems.length - 1; i += 1) {
    const resolvedCur = resolvedItems[i];
    if (resolvedCur.kind !== 'fragment') continue;
    const frag = resolvedCur.fragment;
    if (frag.kind !== 'para') continue;
    if (frag.continuesOnNext) continue;

    if (!isResolvedFragmentWithBorders(resolvedCur)) continue;
    const borders = resolvedCur.paragraphBorders;

    const resolvedNext = resolvedItems[i + 1];
    if (resolvedNext.kind !== 'fragment') continue;
    const next = resolvedNext.fragment;
    if (next.kind !== 'para') continue;
    if (next.continuesFromPrev) continue;
    if (next.blockId === frag.blockId) continue;

    if (!isResolvedFragmentWithBorders(resolvedNext)) continue;
    const nextBorders = resolvedNext.paragraphBorders;

    const curHash =
      'paragraphBorderHash' in resolvedCur && (resolvedCur as ResolvedFragmentItem).paragraphBorderHash
        ? (resolvedCur as ResolvedFragmentItem).paragraphBorderHash!
        : hashParagraphBorders(borders);
    const nextHash =
      'paragraphBorderHash' in resolvedNext && (resolvedNext as ResolvedFragmentItem).paragraphBorderHash
        ? (resolvedNext as ResolvedFragmentItem).paragraphBorderHash!
        : hashParagraphBorders(nextBorders);
    if (curHash !== nextHash) continue;

    if (frag.x !== next.x) continue;

    pairFlags.add(i);

    if (isBetweenBorderNone(borders) && isBetweenBorderNone(nextBorders)) {
      noBetweenPairs.add(i);
    }
  }

  const result = new Map<number, BetweenBorderInfo>();

  for (const i of pairFlags) {
    const resolvedCur = resolvedItems[i];
    const resolvedNext = resolvedItems[i + 1];
    if (resolvedCur.kind !== 'fragment' || resolvedNext.kind !== 'fragment') continue;
    const frag = resolvedCur.fragment;
    const next = resolvedNext.fragment;
    const fragHeight = 'height' in resolvedCur && resolvedCur.height != null ? resolvedCur.height : 0;
    const gapBelow = Math.max(0, next.y - (frag.y + fragHeight));
    const isNoBetween = noBetweenPairs.has(i);

    if (!result.has(i)) {
      result.set(i, {
        showBetweenBorder: !isNoBetween,
        suppressTopBorder: false,
        suppressBottomBorder: isNoBetween,
        gapBelow,
      });
    } else {
      const existing = result.get(i)!;
      existing.showBetweenBorder = !isNoBetween;
      existing.suppressBottomBorder = isNoBetween;
      existing.gapBelow = gapBelow;
    }

    if (!result.has(i + 1)) {
      result.set(i + 1, {
        showBetweenBorder: false,
        suppressTopBorder: true,
        suppressBottomBorder: false,
        gapBelow: 0,
      });
    } else {
      result.get(i + 1)!.suppressTopBorder = true;
    }
  }

  return result;
};
