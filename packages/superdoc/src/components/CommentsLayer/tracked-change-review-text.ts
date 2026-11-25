import {
  trackedChangeLabelQuotesDocument,
  translateTrackedChangeLabel,
  type TrackedChangeLabelMessage,
} from '@superdoc/contracts';
import type { SuperDocI18n } from '../../core/i18n/create-i18n.js';
import type { SuperDocStringKey } from '../../core/i18n/messages/index.js';

export type ReviewText = { readonly text: string; readonly documentText?: true };

export type ReviewSummaryPart = ReviewText & { readonly className: string };

type ReviewI18n = Pick<SuperDocI18n, 'lookup' | 't' | 'formatNumber'>;

type CardComment = {
  readonly trackedChangeDisplayType?: string | null;
  readonly trackedChangeType?: string | null;
  readonly trackedChangeText?: string | null;
  readonly deletedText?: string | null;
};

type CardExcerpt = { readonly text: string; readonly className: string };

type CardVariant = {
  readonly key: Extract<SuperDocStringKey, `trackChanges.card${string}`>;
  readonly excerpts?: Readonly<Record<string, CardExcerpt>>;
};

const PLACEHOLDER = /\{(\w+)\}/g;

const MEASURE_FORMAT: Intl.NumberFormatOptions = { useGrouping: false };

function formatMeasure(i18n: ReviewI18n): (value: number) => string {
  return (value) => i18n.formatNumber(value, MEASURE_FORMAT);
}

export function trackedChangeLabelText(
  i18n: ReviewI18n,
  message: TrackedChangeLabelMessage | null | undefined,
  fallback: string | null | undefined,
): ReviewText | null {
  const text = message ? translateTrackedChangeLabel(message, i18n.lookup, formatMeasure(i18n)) : undefined;
  if (text === undefined || !message) return fallback ? { text: fallback } : null;
  return trackedChangeLabelQuotesDocument(message) ? { text, documentText: true } : { text };
}

function quoted(text: string | null | undefined, className: string): CardExcerpt {
  return { text: `"${text ?? ''}"`, className };
}

function cardVariant(comment: CardComment): CardVariant | null {
  const inserted = quoted(comment.trackedChangeText, 'tracked-change-text is-inserted');
  const deleted = quoted(comment.deletedText, 'tracked-change-text is-deleted');
  const displayType = comment.trackedChangeDisplayType;
  if (displayType === 'hyperlinkAdded') return { key: 'trackChanges.cardAddedHyperlink', excerpts: { text: inserted } };
  if (displayType === 'hyperlinkModified') {
    return { key: 'trackChanges.cardChangedHyperlink', excerpts: { text: inserted } };
  }
  if (displayType === 'paragraphSplit') return { key: 'trackChanges.cardAddedNewLine' };
  if (displayType === 'tableInsert') return { key: 'trackChanges.cardAddedTable' };
  if (displayType === 'tableDelete') return { key: 'trackChanges.cardDeletedTable' };
  if (comment.trackedChangeType === 'trackFormat') {
    return {
      key: 'trackChanges.cardFormat',
      excerpts: { text: { text: comment.trackedChangeText ?? '', className: 'tracked-change-text' } },
    };
  }
  if (comment.trackedChangeType === 'both') {
    return { key: 'trackChanges.cardReplaced', excerpts: { deleted, inserted } };
  }
  if (comment.deletedText === '\n') return { key: 'trackChanges.cardDeletedLineBreak' };
  if (comment.trackedChangeText === '\n') return { key: 'trackChanges.cardAddedLineBreak' };
  if (comment.deletedText) return { key: 'trackChanges.cardDeleted', excerpts: { text: deleted } };
  if (comment.trackedChangeText) return { key: 'trackChanges.cardAdded', excerpts: { text: inserted } };
  return null;
}

export function trackedChangeCardSummary(i18n: ReviewI18n, comment: CardComment): ReviewSummaryPart[] | null {
  const variant = cardVariant(comment);
  if (!variant) return null;
  const template = i18n.t(variant.key);
  const parts: ReviewSummaryPart[] = [];
  let cursor = 0;
  const pushPackText = (text: string) => {
    if (text) parts.push({ text, className: 'change-type' });
  };
  for (const match of template.matchAll(PLACEHOLDER)) {
    const excerpt = variant.excerpts?.[match[1] ?? ''];
    if (!excerpt) continue;
    pushPackText(template.slice(cursor, match.index));
    parts.push({ text: excerpt.text, className: excerpt.className, documentText: true });
    cursor = match.index + match[0].length;
  }
  pushPackText(template.slice(cursor));
  return parts;
}
