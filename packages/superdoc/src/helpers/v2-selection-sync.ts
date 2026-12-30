type V2SelectionPoint = { blockId?: unknown; blockOffset?: unknown };

type V2RangeSnapshotInput = { anchor?: V2SelectionPoint | null; focus?: V2SelectionPoint | null };

export const isV2RangeSnapshot = (snapshot: V2RangeSnapshotInput | null | undefined): boolean =>
  Boolean(
    snapshot?.anchor &&
    snapshot?.focus &&
    (snapshot.anchor.blockId !== snapshot.focus.blockId || snapshot.anchor.blockOffset !== snapshot.focus.blockOffset),
  );

export const hasOutsideV2DomRangeSelection = (
  selection: Selection | null | undefined,
  root: Node | null | undefined,
): boolean => {
  if (!selection || selection.rangeCount < 1 || selection.isCollapsed || !root) return false;
  const range = selection.getRangeAt(0);
  return !root.contains(range.startContainer) && !root.contains(range.endContainer);
};

export const shouldPreserveHostV2Selection = (
  documentMode: string | null | undefined,
  hostSnapshot: V2RangeSnapshotInput | null | undefined,
): boolean => {
  if (documentMode !== 'editing' && documentMode !== 'suggesting') return false;
  return isV2RangeSnapshot(hostSnapshot);
};

export const shouldRetainV2FloatingSelection = (
  hasHostRange: boolean,
  selectionPosition: { source?: unknown } | null | undefined,
): boolean => hasHostRange === true && selectionPosition?.source === 'document-editor';
