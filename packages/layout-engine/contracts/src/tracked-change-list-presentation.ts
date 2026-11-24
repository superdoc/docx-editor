import { isPlainObject } from './ooxml-z-index.js';
import {
  formatTrackedChangeListLabel,
  trackedChangeLabel,
  type TrackedChangeLabelCode,
  type TrackedChangeLabelMessage,
} from './tracked-change-labels.js';

type ListDeltaKind =
  | 'list-add'
  | 'list-remove'
  | 'list-level'
  | 'list-style'
  | 'list-restart'
  | 'indent'
  | 'other-format';

type ListDeltaSide = {
  hasNumPr: boolean;
  numId: string | null;
  ilvl: number | null;
  styleKind: string | null;
};

type ListMemberDelta = {
  kind: ListDeltaKind;
  from: ListDeltaSide;
  to: ListDeltaSide;
  levelDirection?: 'indent' | 'outdent';
  restartAt?: number;
};

type ListDeltaSummary = {
  uniformKind: ListDeltaKind | null;
  counts: Partial<Record<ListDeltaKind, number>>;
};

export type ListReviewDetailLine = { excerpt: string; label: string; labelMessage: TrackedChangeLabelMessage };

export type ListReviewPresentation = {
  label: string;
  labelMessage: TrackedChangeLabelMessage;
  detailLines: ListReviewDetailLine[] | null;
};

type ListReviewPresentationInput = {
  listDeltas?: unknown;
  listDeltaSummary?: unknown;
  memberExcerpts?: readonly string[];
};

const LIST_SEMANTIC_KINDS: ReadonlySet<string> = new Set([
  'list-add',
  'list-remove',
  'list-level',
  'list-style',
  'list-restart',
]);

const STYLE_KIND_NOUNS: Readonly<Record<string, TrackedChangeLabelCode>> = Object.freeze({
  bullet: 'listStyleBullets',
  number: 'listStyleNumbers',
  letter: 'listStyleLetters',
  roman: 'listStyleRomanNumerals',
  other: 'listStyleOther',
});

function styleKindNoun(styleKind: string | null | undefined): TrackedChangeLabelCode | null {
  if (typeof styleKind !== 'string') return null;
  return STYLE_KIND_NOUNS[styleKind] ?? null;
}

function presentation(labelMessage: TrackedChangeLabelMessage): ListReviewPresentation {
  return { label: formatTrackedChangeListLabel(labelMessage), labelMessage, detailLines: null };
}

function listStyleLabel(deltas: readonly ListMemberDelta[]): TrackedChangeLabelMessage {
  const fromKinds = new Set(deltas.map((delta) => delta.from?.styleKind ?? null));
  const toKinds = new Set(deltas.map((delta) => delta.to?.styleKind ?? null));
  if (fromKinds.size !== 1 || toKinds.size !== 1) return trackedChangeLabel('changedListStyle');
  const fromNoun = styleKindNoun(fromKinds.values().next().value);
  const toNoun = styleKindNoun(toKinds.values().next().value);
  if (!fromNoun || !toNoun || fromNoun === toNoun) return trackedChangeLabel('changedListStyle');
  return trackedChangeLabel('changedListStyleFromTo', {
    from: trackedChangeLabel(fromNoun),
    to: trackedChangeLabel(toNoun),
  });
}

function listRestartLabel(deltas: readonly ListMemberDelta[]): TrackedChangeLabelMessage {
  const restartValues = new Set(deltas.map((delta) => (typeof delta.restartAt === 'number' ? delta.restartAt : null)));
  const only = restartValues.size === 1 ? restartValues.values().next().value : null;
  return only == null
    ? trackedChangeLabel('restartedNumbering')
    : trackedChangeLabel('restartedNumberingAt', { start: only });
}

function listMemberVerb(delta: ListMemberDelta): TrackedChangeLabelMessage {
  switch (delta?.kind) {
    case 'list-add':
      return trackedChangeLabel('addedToList');
    case 'list-remove':
      return trackedChangeLabel('removedFromList');
    case 'list-level':
      if (delta.levelDirection === 'outdent') return trackedChangeLabel('outdentedItem');
      if (delta.levelDirection === 'indent') return trackedChangeLabel('indentedItem');
      return trackedChangeLabel('changedListLevel');
    case 'list-style':
      return listStyleLabel([delta]);
    case 'list-restart':
      return listRestartLabel([delta]);
    case 'indent':
      return trackedChangeLabel('changedIndent');
    default:
      return trackedChangeLabel('changedFormatting');
  }
}

function countedLabel(
  memberCount: number,
  single: TrackedChangeLabelCode,
  many: TrackedChangeLabelCode,
): ListReviewPresentation {
  return presentation(
    memberCount === 1 ? trackedChangeLabel(single) : trackedChangeLabel(many, { count: memberCount }),
  );
}

function buildListReviewPresentation(
  input: ListReviewPresentationInput | null | undefined,
): ListReviewPresentation | null {
  const safe: ListReviewPresentationInput = isPlainObject(input) ? input : {};
  const deltas: ListMemberDelta[] = Array.isArray(safe.listDeltas)
    ? (safe.listDeltas.filter((delta) => isPlainObject(delta)) as ListMemberDelta[])
    : [];
  const summary = isPlainObject(safe.listDeltaSummary) ? (safe.listDeltaSummary as ListDeltaSummary) : null;
  if (deltas.length === 0 || !summary || !isPlainObject(summary.counts)) return null;

  const hasListSemantics = deltas.some((delta) => LIST_SEMANTIC_KINDS.has(delta.kind));
  if (!hasListSemantics) return null;

  const memberCount = deltas.length;
  const uniformKind =
    typeof summary.uniformKind === 'string' && deltas.every((delta) => delta.kind === summary.uniformKind)
      ? summary.uniformKind
      : null;

  if (uniformKind === 'list-add') return countedLabel(memberCount, 'addedToList', 'addedItemsToList');
  if (uniformKind === 'list-remove') return countedLabel(memberCount, 'removedFromList', 'removedItemsFromList');
  if (uniformKind === 'list-level') {
    const directions = new Set(deltas.map((delta) => delta.levelDirection ?? null));
    const direction = directions.size === 1 ? directions.values().next().value : null;
    if (direction === 'indent') return countedLabel(memberCount, 'indentedItem', 'indentedItems');
    if (direction === 'outdent') return countedLabel(memberCount, 'outdentedItem', 'outdentedItems');
    return buildMixedPresentation(deltas, safe.memberExcerpts);
  }
  if (uniformKind === 'list-style') return presentation(listStyleLabel(deltas));
  if (uniformKind === 'list-restart') return presentation(listRestartLabel(deltas));

  return buildMixedPresentation(deltas, safe.memberExcerpts);
}

function buildMixedPresentation(
  deltas: readonly ListMemberDelta[],
  memberExcerpts: readonly string[] | undefined,
): ListReviewPresentation {
  const excerpts = Array.isArray(memberExcerpts) ? memberExcerpts : [];
  const labelMessage =
    deltas.length === 1
      ? trackedChangeLabel('changedListFormattingOneItem')
      : trackedChangeLabel('changedListFormattingItems', { count: deltas.length });
  return {
    label: formatTrackedChangeListLabel(labelMessage),
    labelMessage,
    detailLines: deltas.map((delta, index) => {
      const lineMessage = listMemberVerb(delta);
      return {
        excerpt: typeof excerpts[index] === 'string' ? excerpts[index] : '',
        label: formatTrackedChangeListLabel(lineMessage),
        labelMessage: lineMessage,
      };
    }),
  };
}

export function trackedChangeListPresentation(change: unknown): ListReviewPresentation | null {
  if (!isPlainObject(change)) return null;
  const { type, subtype } = change;
  const mergesItems = change.listActionKind === 'merge-items';
  if ((type === 'deletion' || type === 'delete') && mergesItems && subtype !== 'page-break-deletion') {
    return presentation(trackedChangeLabel('mergedListItems'));
  }
  if (type === 'structural' && subtype === 'paragraph-mark-deletion' && mergesItems) {
    return presentation(trackedChangeLabel('mergedListItems'));
  }
  if (type === 'structural' && subtype === 'paragraph-mark-insertion' && change.targetIsListItem === true) {
    return presentation(trackedChangeLabel('splitListItem'));
  }
  if (type === 'formatting' || type === 'format') {
    return buildListReviewPresentation({
      listDeltas: change.listDeltas,
      listDeltaSummary: change.listDeltaSummary,
      memberExcerpts: typeof change.excerpt === 'string' ? change.excerpt.split('\n') : [],
    });
  }
  return null;
}
