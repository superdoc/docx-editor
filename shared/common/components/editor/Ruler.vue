<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, reactive, ref, shallowRef, toRaw, watch, type CSSProperties } from 'vue';
import {
  generateRulerDefinitionFromPx,
  clampHandlePosition,
  calculateMarginFromHandle,
} from '../../helpers/ruler-core';
import type { RulerDefinition, RulerTick } from '../../helpers/ruler-core';
import { createUiTranslator } from '../../helpers/ui-text';
import type { V2UiI18n } from '../../helpers/ui-i18n';
import { editor } from '../../ui-strings/editor';
import type {
  PageMarginSide,
  PageMarginsChangePayload,
  RulerContext,
  RulerIndentMarker,
  RulerPageLayout,
  RulerParagraph,
  RulerViewedPage,
} from './ruler-types';

const PPI = 96;
const MIN_CONTENT_SIZE_PX = 200;
const TWIPS_PER_PX = 15;
const MIN_INDENT_TEXT_WIDTH_PX = 820 / TWIPS_PER_PX;
const INDENT_SNAP_PX = { in: PPI / 16, cm: PPI / 2.54 / 4 } as const;

type HorizontalHandleSide = 'left' | 'right';
type VerticalHandleSide = 'top' | 'bottom';
type RulerAxis = 'horizontal' | 'vertical';

interface MarginHandle {
  side: PageMarginSide;
  position: number;
}

interface PendingCommittedHandle extends MarginHandle {
  sectionId: string | null;
  sectionIndex: number;
  renderEpoch: number | null;
  viewedPage?: RulerViewedPage;
}

type IndentMarkerKind = RulerIndentMarker;

interface IndentValues {
  left: number;
  right: number;
  offset: number;
}

interface IndentDrag {
  kind: IndentMarkerKind;
  paragraph: RulerParagraph;
  layout: RulerPageLayout;
  start: IndentValues;
  grabOffset: number;
  startClientX: number;
}

const props = defineProps<{
  pageLayout: RulerPageLayout;
  measurementUnit?: 'in' | 'cm';
  viewedPage?: RulerViewedPage | null;
  i18n?: V2UiI18n;
}>();

const editorStrings = computed(() => createUiTranslator('editor', editor, props.i18n));
const INDENT_MARKER_LABELS = {
  'first-line': 'rulerFirstLineIndent',
  hanging: 'rulerHangingIndent',
  left: 'rulerLeftIndent',
  right: 'rulerRightIndent',
} as const;
const indentMarkerLabel = (kind: IndentMarkerKind) => editorStrings.value.string(INDENT_MARKER_LABELS[kind]);

const emit = defineEmits<{
  'page-margins-change': [payload: PageMarginsChangePayload];
}>();

const ruler = ref<HTMLElement | null>(null);
const context = ref<RulerContext | null>(null);
const isDragging = ref(false);
const isCommitting = ref(false);
const pendingCommittedHandle = ref<PendingCommittedHandle | null>(null);
const currentHandle = ref<MarginHandle | null>(null);
const showVerticalIndicator = ref(false);
const initialBasePosition = ref(0);
let dragOffsetBasePosition = 0;
let verticalDrag: { page: RulerViewedPage; layout: RulerPageLayout; startClientY: number; clientY: number } | null =
  null;

const leftHandle = reactive<MarginHandle>({ side: 'left', position: 0 });
const rightHandle = reactive<MarginHandle>({ side: 'right', position: 0 });
const topHandle = reactive<MarginHandle>({ side: 'top', position: 0 });
const bottomHandle = reactive<MarginHandle>({ side: 'bottom', position: 0 });

const rulerHandleActiveColor = 'var(--sd-ui-ruler-handle-active-bg, #2563EB66)';
const rulerHandleIdleColor = 'var(--sd-ui-ruler-handle-bg, #CCCCCC)';
const rulerHandleCurrentColor = ref(rulerHandleIdleColor);

let unsubscribeContext: (() => void) | null = null;

const zoomScale = computed(() => context.value?.zoom?.scale ?? 1);
const verticalZoomScale = computed(() => props.viewedPage?.context.zoom.scale ?? 1);
const baseWidthPx = computed(() => context.value?.base.widthPx ?? 8.5 * PPI);

const isEditable = computed(() => Boolean(context.value?.editable));
const isVerticalEditable = computed(() => Boolean(props.viewedPage?.context.editable));

const indentDrag = shallowRef<IndentDrag | null>(null);
const indentPreview = ref<{ firstParagraphId: string; values: IndentValues } | null>(null);
const isCommittingIndent = ref(false);

const activeParagraph = computed(() => context.value?.paragraph ?? null);
const isIndentEditable = computed(() => Boolean(activeParagraph.value?.editable));
const hoveredIndent = ref<IndentMarkerKind | null>(null);

const indentMarkerGroup = (kind: IndentMarkerKind) => (kind === 'hanging' ? 'left' : kind);

const isIndentHighlighted = (kind: IndentMarkerKind) => {
  const highlighted = indentDrag.value?.kind ?? hoveredIndent.value;
  return isIndentEditable.value && highlighted != null && indentMarkerGroup(highlighted) === indentMarkerGroup(kind);
};

const indentValuesOf = (paragraph: RulerParagraph): IndentValues => ({
  left: paragraph.leftPx,
  right: paragraph.rightPx,
  offset: paragraph.firstLinePx - paragraph.hangingPx,
});

const displayedIndentValues = computed<IndentValues | null>(() => {
  const paragraph = activeParagraph.value;
  if (!paragraph) return null;
  const preview = indentPreview.value;
  return preview && preview.firstParagraphId === paragraph.firstParagraphId
    ? preview.values
    : indentValuesOf(paragraph);
});

const contentEdges = (base: RulerContext['base'], paragraph: RulerParagraph) => ({
  contentLeft: (base.marginLeftPx ?? 0) + paragraph.insetStartPx,
  contentRight: base.widthPx - (base.marginRightPx ?? 0) - paragraph.insetEndPx,
});

const markerX = (kind: IndentMarkerKind, positions: { left: number; firstLine: number; right: number }) =>
  kind === 'first-line' ? positions.firstLine : kind === 'right' ? positions.right : positions.left;

const indentMarkerPositions = computed(() => {
  const paragraph = activeParagraph.value;
  const values = displayedIndentValues.value;
  const base = context.value?.base;
  if (!paragraph || !values || !base) return null;
  const { contentLeft, contentRight } = contentEdges(base, paragraph);
  const left = contentLeft + values.left;
  return { left, hanging: left, firstLine: left + values.offset, right: contentRight - values.right };
});

const indentMarkerStyle = (kind: IndentMarkerKind): CSSProperties => {
  const positions = indentMarkerPositions.value;
  if (!positions) return { display: 'none' };
  const x = markerX(kind, positions);
  return { left: `${x * zoomScale.value}px` };
};

const indentDragIndicatorStyle = computed<CSSProperties>(() => {
  const drag = indentDrag.value;
  const positions = indentMarkerPositions.value;
  if (!drag || !positions) return { display: 'none' };
  const x = markerX(drag.kind, positions);
  const stage = ruler.value?.ownerDocument?.querySelector('[data-editor-mount="v2"]') ?? null;
  const stageHeight = stage?.getBoundingClientRect().height ?? null;
  return { left: `${x * zoomScale.value}px`, minHeight: stageHeight ? `${stageHeight}px` : '100%' };
});

const snapIndent = (px: number) => {
  const step = INDENT_SNAP_PX[props.measurementUnit ?? 'in'];
  return Math.round(px / step) * step;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

const proposeIndentValues = (drag: IndentDrag, clientX: number, unsnapped: boolean): IndentValues | null => {
  const base = context.value?.base;
  if (!base) return null;
  const snap = (px: number) => (unsnapped ? px : snapIndent(px));
  const { paragraph, start } = drag;
  const { contentLeft, contentRight } = contentEdges(base, paragraph);
  const pageRight = base.widthPx;
  const x = horizontalBasePosition(clientX) - drag.grabOffset;
  const rightX = contentRight - start.right;
  const leftX = contentLeft + start.left;
  const firstX = leftX + start.offset;
  switch (drag.kind) {
    case 'first-line': {
      const next = contentLeft + snap(clamp(x, 0, rightX - MIN_INDENT_TEXT_WIDTH_PX) - contentLeft);
      return { ...start, offset: clamp(next, 0, rightX - MIN_INDENT_TEXT_WIDTH_PX) - leftX };
    }
    case 'hanging': {
      const next = contentLeft + snap(clamp(x, 0, rightX - MIN_INDENT_TEXT_WIDTH_PX) - contentLeft);
      const left = clamp(next, 0, rightX - MIN_INDENT_TEXT_WIDTH_PX) - contentLeft;
      return { ...start, left, offset: firstX - (contentLeft + left) };
    }
    case 'left': {
      const min = Math.max(0, -start.offset);
      const max = rightX - MIN_INDENT_TEXT_WIDTH_PX - Math.max(0, start.offset);
      const next = contentLeft + snap(clamp(x, min, max) - contentLeft);
      return { ...start, left: clamp(next, min, max) - contentLeft };
    }
    case 'right': {
      const min = Math.max(leftX, firstX) + MIN_INDENT_TEXT_WIDTH_PX;
      const next = contentRight - snap(contentRight - clamp(x, min, pageRight));
      return { ...start, right: contentRight - clamp(next, min, pageRight) };
    }
  }
};

const toTwips = (px: number) => Math.round(px * TWIPS_PER_PX);

const markerPosition = (kind: IndentMarkerKind, values: IndentValues) =>
  kind === 'right' ? values.right : kind === 'first-line' ? values.left + values.offset : values.left;

const sameIndentValues = (a: IndentValues, b: IndentValues) =>
  Math.abs(a.left - b.left) < 0.5 && Math.abs(a.right - b.right) < 0.5 && Math.abs(a.offset - b.offset) < 0.5;

const handleIndentMouseDown = (event: MouseEvent, kind: IndentMarkerKind) => {
  const paragraph = activeParagraph.value;
  if (!paragraph?.editable || isDragging.value || indentDrag.value || isCommittingIndent.value || isCommitting.value)
    return;
  const positions = indentMarkerPositions.value;
  if (!positions || typeof props.pageLayout.setParagraphIndent !== 'function') return;
  const grabbedX = markerX(kind, positions);
  indentDrag.value = {
    kind,
    paragraph,
    layout: toRaw(props.pageLayout),
    start: indentValuesOf(paragraph),
    grabOffset: horizontalBasePosition(event.clientX) - grabbedX,
    startClientX: event.clientX,
  };
  event.preventDefault();
  event.stopPropagation();
};

const handleIndentMouseMove = (event: MouseEvent) => {
  const drag = indentDrag.value;
  if (!drag) return;
  if (
    drag.layout !== toRaw(props.pageLayout) ||
    activeParagraph.value?.firstParagraphId !== drag.paragraph.firstParagraphId
  ) {
    cancelIndentDrag();
    return;
  }
  if (Math.abs(event.clientX - drag.startClientX) < 1) {
    indentPreview.value = null;
    return;
  }
  const values = proposeIndentValues(drag, event.clientX, event.altKey);
  if (values) indentPreview.value = { firstParagraphId: drag.paragraph.firstParagraphId, values };
};

const cancelIndentDrag = () => {
  indentDrag.value = null;
  indentPreview.value = null;
};

const handleIndentMouseUp = async (event: MouseEvent) => {
  const drag = indentDrag.value;
  if (!drag) return;
  handleIndentMouseMove(event);
  const preview = indentPreview.value;
  indentDrag.value = null;
  const layout = drag.layout;
  if (
    !preview ||
    layout !== toRaw(props.pageLayout) ||
    sameIndentValues(preview.values, drag.start) ||
    !layout.setParagraphIndent
  ) {
    indentPreview.value = null;
    return;
  }
  const { paragraph } = drag;
  isCommittingIndent.value = true;
  try {
    const result = await layout.setParagraphIndent({
      firstParagraphId: paragraph.firstParagraphId,
      lastParagraphId: paragraph.lastParagraphId,
      marker: drag.kind,
      positionTwips: toTwips(markerPosition(drag.kind, preview.values)),
    });
    if (result?.status !== 'committed') console.warn('[SuperDoc][v2] ruler indent commit rejected', result);
  } catch (err) {
    console.warn('[SuperDoc][v2] ruler indent commit failed', err);
  } finally {
    isCommittingIndent.value = false;
    indentPreview.value = null;
    if (layout === toRaw(props.pageLayout)) {
      try {
        updateFromContext(layout.getActiveRulerContext?.() ?? null);
      } catch {}
    }
  }
};

const contextTargetsPendingCommit = (next: RulerContext, pending: PendingCommittedHandle) =>
  pending.sectionId != null
    ? next.sectionId === pending.sectionId
    : next.sectionId == null && next.sectionIndex === pending.sectionIndex;

const axisForSide = (side: PageMarginSide): RulerAxis =>
  side === 'left' || side === 'right' ? 'horizontal' : 'vertical';

const startEndSide = (side: PageMarginSide): HorizontalHandleSide =>
  side === 'left' || side === 'top' ? 'left' : 'right';

const sameViewedPage = (page: RulerViewedPage, current: RulerViewedPage | null | undefined) =>
  current != null &&
  page.mountId === current.mountId &&
  page.pageId === current.pageId &&
  page.context.pageIndex === current.context.pageIndex &&
  page.context.sectionId === current.context.sectionId;

const sameVerticalDragTarget = (page: RulerViewedPage, current: RulerViewedPage | null | undefined) =>
  current?.context.editable &&
  sameViewedPage(page, current) &&
  page.modeVersion === current.modeVersion &&
  page.commitSequence === current.commitSequence &&
  page.context.zoom.scale === current.context.zoom.scale &&
  page.context.base.heightPx === current.context.base.heightPx &&
  page.context.base.marginTopPx === current.context.base.marginTopPx &&
  page.context.base.marginBottomPx === current.context.base.marginBottomPx;

const pendingTargetsAxis = (next: RulerContext, pending: PendingCommittedHandle, axis: RulerAxis) =>
  axisForSide(pending.side) === axis &&
  contextTargetsPendingCommit(next, pending) &&
  (!pending.viewedPage || sameViewedPage(pending.viewedPage, props.viewedPage));

const handleForSide = (side: PageMarginSide): MarginHandle => {
  switch (side) {
    case 'left':
      return leftHandle;
    case 'right':
      return rightHandle;
    case 'top':
      return topHandle;
    case 'bottom':
      return bottomHandle;
  }
};

const oppositeSide = (side: PageMarginSide): PageMarginSide => {
  switch (side) {
    case 'left':
      return 'right';
    case 'right':
      return 'left';
    case 'top':
      return 'bottom';
    case 'bottom':
      return 'top';
  }
};

const handlePositionFromContext = (next: RulerContext, side: PageMarginSide) => {
  switch (side) {
    case 'left':
      return next.base.marginLeftPx ?? 0;
    case 'right':
      return next.base.widthPx - (next.base.marginRightPx ?? 0);
    case 'top':
      return next.base.marginTopPx ?? 0;
    case 'bottom':
      return next.base.heightPx - (next.base.marginBottomPx ?? 0);
  }
};

const reseatFromContext = (axis: RulerAxis) => {
  if (isDragging.value && currentHandle.value && axisForSide(currentHandle.value.side) === axis) return;
  const next = axis === 'horizontal' ? context.value : props.viewedPage?.context;
  if (!next) return;
  const pending = pendingCommittedHandle.value;
  if (pending && pendingTargetsAxis(next, pending, axis)) {
    const matchesCommittedHandle =
      pending.renderEpoch != null &&
      next.renderEpoch >= pending.renderEpoch &&
      Math.abs(handlePositionFromContext(next, pending.side) - pending.position) < 0.5;
    const newerVerticalPaint =
      axis === 'vertical' && pending.renderEpoch != null && next.renderEpoch > pending.renderEpoch;
    if (!matchesCommittedHandle && !newerVerticalPaint) {
      handleForSide(pending.side).position = pending.position;
      return;
    }
    pendingCommittedHandle.value = null;
  }
  const handles = axis === 'horizontal' ? [leftHandle, rightHandle] : [topHandle, bottomHandle];
  for (const handle of handles) handle.position = handlePositionFromContext(next, handle.side);
};

const updateFromContext = (next: RulerContext | null | undefined) => {
  context.value = next ?? null;
  reseatFromContext('horizontal');
};

const rulerDefinition = computed<RulerDefinition | null>(() => {
  const base = context.value?.base;
  if (!base) return null;
  try {
    return generateRulerDefinitionFromPx({
      pageWidthPx: base.widthPx,
      pageHeightPx: base.heightPx,
      leftMarginPx: base.marginLeftPx,
      rightMarginPx: base.marginRightPx,
      unit: props.measurementUnit ?? 'in',
    });
  } catch (err) {
    console.warn('[SuperDoc][v2] ruler definition failed', err);
    return null;
  }
});

const wrapperStyle = computed<CSSProperties>(() => {
  const scaled = baseWidthPx.value * zoomScale.value;
  return {
    width: `${scaled}px`,
    minWidth: `${scaled}px`,
    height: '25px',
    overflow: 'visible',
    flexShrink: 0,
    position: 'relative',
  };
});

const innerStyle = computed<CSSProperties>(() => {
  const scaled = baseWidthPx.value * zoomScale.value;
  return {
    width: `${scaled}px`,
    height: '25px',
  };
});

const getTickStyle = (tick: RulerTick): CSSProperties => ({
  position: 'absolute',
  left: `${tick.x * zoomScale.value}px`,
  bottom: '0',
  width: '1px',
  height: tick.height,
  backgroundColor: 'var(--sd-ui-ruler-text, #666)',
  pointerEvents: 'none',
});

const getHorizontalHandlePosition = (side: HorizontalHandleSide): CSSProperties => ({
  left: `${handleForSide(side).position * zoomScale.value}px`,
});

const getVerticalHandlePosition = (side: VerticalHandleSide): CSSProperties => ({
  top: `${handleForSide(side).position * verticalZoomScale.value}px`,
});

const verticalRulerStyle = computed<CSSProperties>(() => ({
  position: 'fixed',
  left: `${props.viewedPage?.rect.left ?? -25}px`,
  top: `${props.viewedPage?.rect.top ?? 0}px`,
  width: '25px',
  height: '0px',
  visibility: props.viewedPage ? 'visible' : 'hidden',
}));

const horizontalBasePosition = (clientX: number) =>
  ruler.value ? (clientX - ruler.value.getBoundingClientRect().left) / (zoomScale.value || 1) : clientX;

const getDragIndicatorStyle = computed<CSSProperties>(() => {
  if (!ruler.value || !currentHandle.value) {
    return { left: '0px', minHeight: '100%' };
  }
  const axis = axisForSide(currentHandle.value.side);
  if (axis === 'vertical') {
    const pageRect = props.viewedPage?.rect;
    if (!pageRect) return { display: 'none' };
    return {
      position: 'fixed',
      left: `${pageRect.left}px`,
      top: `${pageRect.top + currentHandle.value.position * verticalZoomScale.value}px`,
      minWidth: `${pageRect.width}px`,
    };
  }
  const parent = ruler.value.parentElement;
  const stage = parent?.ownerDocument?.querySelector('[data-editor-mount="v2"]') ?? null;
  const stageHeight = stage?.getBoundingClientRect().height ?? null;
  return {
    left: `${currentHandle.value.position * zoomScale.value}px`,
    minHeight: stageHeight ? `${stageHeight}px` : '100%',
  };
});

const styleVars = computed<CSSProperties>(() => ({
  '--alignment': 'flex-end',
  '--ruler-handle-color': rulerHandleCurrentColor.value,
  '--ruler-handle-active-color': rulerHandleActiveColor,
}));

const setHandleActive = () => {
  rulerHandleCurrentColor.value = rulerHandleActiveColor;
};
const setHandleIdle = () => {
  rulerHandleCurrentColor.value = rulerHandleIdleColor;
};

const endDrag = () => {
  isDragging.value = false;
  showVerticalIndicator.value = false;
  setHandleIdle();
  currentHandle.value = null;
  verticalDrag = null;
};

const handleMouseDown = (event: MouseEvent, side: PageMarginSide) => {
  const axis = axisForSide(side);
  const page = axis === 'vertical' ? props.viewedPage : null;
  const ctx = axis === 'horizontal' ? context.value : page?.context;
  const pending = pendingCommittedHandle.value;
  if (
    !ctx?.editable ||
    isDragging.value ||
    isCommitting.value ||
    indentDrag.value ||
    isCommittingIndent.value ||
    (pending && pending.side === side && pendingTargetsAxis(ctx, pending, axis))
  )
    return;
  if (page) {
    if (!sameVerticalDragTarget(page, props.pageLayout.getViewedRulerPage?.())) return;
    verticalDrag = { page, layout: props.pageLayout, startClientY: event.clientY, clientY: event.clientY };
  }
  isDragging.value = true;
  setHandleActive();
  currentHandle.value = handleForSide(side);
  initialBasePosition.value = currentHandle.value.position;
  if (axis === 'horizontal')
    dragOffsetBasePosition = horizontalBasePosition(event.clientX) - currentHandle.value.position;
  showVerticalIndicator.value = true;
  event.preventDefault();
};

const updateVerticalDrag = (drag: NonNullable<typeof verticalDrag>, handle: MarginHandle, page: RulerViewedPage) => {
  const displacement = drag.clientY - drag.startClientY + drag.page.rect.top - page.rect.top;
  const proposed = initialBasePosition.value + displacement / drag.page.context.zoom.scale;
  const oppositePosition = handleForSide(oppositeSide(handle.side)).position;
  if (handle.side === 'top') {
    const limit = Math.max(oppositePosition - MIN_CONTENT_SIZE_PX, initialBasePosition.value);
    handle.position = Math.max(0, Math.min(limit, proposed));
  } else {
    const limit = Math.min(oppositePosition + MIN_CONTENT_SIZE_PX, initialBasePosition.value);
    handle.position = Math.min(drag.page.context.base.heightPx, Math.max(limit, proposed));
  }
};

const handleMouseMove = (event: MouseEvent) => {
  if (indentDrag.value) {
    handleIndentMouseMove(event);
    return;
  }
  const handle = currentHandle.value;
  if (!isDragging.value || !handle) return;
  const drag = verticalDrag;
  if (drag) {
    const page = drag.layout.getViewedRulerPage?.();
    if (drag.layout !== props.pageLayout || !sameVerticalDragTarget(drag.page, page) || !page) {
      endDrag();
      reseatFromContext('vertical');
      return;
    }
    drag.clientY = event.clientY;
    updateVerticalDrag(drag, handle, page);
    return;
  }
  const proposed = horizontalBasePosition(event.clientX) - dragOffsetBasePosition;
  handle.position = clampHandlePosition(
    proposed,
    startEndSide(handle.side),
    handleForSide(oppositeSide(handle.side)).position,
    baseWidthPx.value,
    MIN_CONTENT_SIZE_PX,
  );
};

const handleMouseUp = async (event: MouseEvent) => {
  if (indentDrag.value) {
    await handleIndentMouseUp(event);
    return;
  }
  if (!isDragging.value) return;
  const handle = currentHandle.value;
  const drag = verticalDrag;
  const layout = props.pageLayout;
  const ctx = drag?.page.context ?? context.value;
  const page = drag ? layout.getViewedRulerPage?.() : null;
  const invalidDrag = drag && (drag.layout !== layout || !sameVerticalDragTarget(drag.page, page) || !page);
  if (drag && handle && page && !invalidDrag) {
    drag.clientY = event.clientY;
    updateVerticalDrag(drag, handle, page);
  }
  endDrag();
  if (!handle || !ctx) return;
  const axis = axisForSide(handle.side);
  if (handle.position === initialBasePosition.value || invalidDrag) {
    reseatFromContext(axis);
    return;
  }

  const inchesValue = calculateMarginFromHandle(
    handle.position,
    startEndSide(handle.side),
    drag ? ctx.base.heightPx : baseWidthPx.value,
    PPI,
  );

  const target = ctx.sectionId != null ? { sectionId: ctx.sectionId } : { sectionIndex: ctx.sectionIndex };

  pendingCommittedHandle.value = {
    side: handle.side,
    position: handle.position,
    sectionId: ctx.sectionId,
    sectionIndex: ctx.sectionIndex,
    renderEpoch: null,
    ...(drag ? { viewedPage: drag.page } : {}),
  };
  isCommitting.value = true;
  try {
    const result = await layout.setMargins({
      ...target,
      [handle.side]: inchesValue,
    });
    if (layout !== props.pageLayout) return;
    if (result?.status === 'committed') {
      const pending = pendingCommittedHandle.value;
      if (pending) pending.renderEpoch = result.renderEpoch;
      const postCommit = drag ? null : (layout.getActiveRulerContext?.() ?? null);
      if (!drag) updateFromContext(postCommit);
      const base =
        postCommit &&
        (result.sectionId != null
          ? postCommit.sectionId === result.sectionId
          : postCommit.sectionIndex === result.sectionIndex)
          ? postCommit.base
          : ctx.base;
      const pxToInches = (v: number | undefined) => (typeof v === 'number' ? v / PPI : undefined);
      const committedMargins = drag
        ? layout.listSections().find((section) => section.sectionId === result.sectionId)?.margins
        : null;
      const value = drag ? (result.applied[handle.side] ?? inchesValue) : inchesValue;
      const pageMargins = {
        left: committedMargins?.left ?? pxToInches(base.marginLeftPx),
        right: committedMargins?.right ?? pxToInches(base.marginRightPx),
        top: committedMargins?.top ?? pxToInches(base.marginTopPx),
        bottom: committedMargins?.bottom ?? pxToInches(base.marginBottomPx),
      };
      pageMargins[handle.side] = value;
      emit('page-margins-change', {
        sectionId: result.sectionId,
        sectionIndex: result.sectionIndex,
        side: handle.side,
        value,
        pageMargins,
      });
    } else {
      pendingCommittedHandle.value = null;
      console.warn('[SuperDoc][v2] ruler margin commit rejected', result);
    }
  } catch (err) {
    pendingCommittedHandle.value = null;
    console.warn('[SuperDoc][v2] ruler margin commit failed', err);
  } finally {
    isCommitting.value = false;
    reseatFromContext(axis);
  }
};

watch(
  () => props.viewedPage,
  (next) => {
    if (verticalDrag) {
      if (!sameVerticalDragTarget(verticalDrag.page, next) || !next) endDrag();
      else if (currentHandle.value) updateVerticalDrag(verticalDrag, currentHandle.value, next);
    }
    reseatFromContext('vertical');
  },
  { immediate: true },
);

onMounted(() => {
  try {
    updateFromContext(props.pageLayout.getActiveRulerContext?.() ?? null);
  } catch {}
  try {
    unsubscribeContext = props.pageLayout.subscribeActiveRulerContext?.(updateFromContext) ?? null;
  } catch (err) {
    console.warn('[SuperDoc][v2] ruler context subscribe failed', err);
  }
  window.addEventListener('mousemove', handleMouseMove);
  window.addEventListener('mouseup', handleMouseUp);
});

onBeforeUnmount(() => {
  window.removeEventListener('mousemove', handleMouseMove);
  window.removeEventListener('mouseup', handleMouseUp);
  try {
    unsubscribeContext?.();
  } catch {}
  unsubscribeContext = null;
});

watch(
  () => props.pageLayout,
  (next, prev) => {
    if (next === prev) return;
    if (verticalDrag) endDrag();
    if (indentDrag.value) cancelIndentDrag();
    pendingCommittedHandle.value = null;
    reseatFromContext('vertical');
    try {
      unsubscribeContext?.();
    } catch {}
    unsubscribeContext = null;
    if (!next) {
      context.value = null;
      return;
    }
    try {
      updateFromContext(next.getActiveRulerContext?.() ?? null);
      unsubscribeContext = next.subscribeActiveRulerContext?.(updateFromContext) ?? null;
    } catch (err) {
      console.warn('[SuperDoc][v2] ruler context resubscribe failed', err);
    }
  },
);
</script>

<template>
  <div
    class="sd-page-ruler-wrapper v2-ruler-wrapper"
    data-superdoc-v2-ruler="true"
    :data-superdoc-v2-ruler-editable="isEditable ? 'true' : 'false'"
    :data-superdoc-v2-ruler-section="context?.sectionId ?? ''"
    :style="[wrapperStyle, styleVars]"
  >
    <div class="sd-page-ruler v2-ruler" ref="ruler" :style="innerStyle">
      <div
        class="sd-page-ruler__margin-handle v2-ruler__margin-handle sd-page-ruler__margin-handle--left v2-ruler__margin-handle--left"
        :class="{ 'sd-page-ruler__margin-handle--display-only v2-ruler__margin-handle--display-only': !isEditable }"
        id="v2-ruler-left-handle"
        data-superdoc-v2-ruler-handle="left"
        @mousedown="(event) => handleMouseDown(event, 'left')"
        :style="getHorizontalHandlePosition('left')"
      ></div>
      <div
        class="sd-page-ruler__margin-handle v2-ruler__margin-handle sd-page-ruler__margin-handle--right v2-ruler__margin-handle--right"
        :class="{ 'sd-page-ruler__margin-handle--display-only v2-ruler__margin-handle--display-only': !isEditable }"
        id="v2-ruler-right-handle"
        data-superdoc-v2-ruler-handle="right"
        @mousedown="(event) => handleMouseDown(event, 'right')"
        :style="getHorizontalHandlePosition('right')"
      ></div>

      <template v-if="activeParagraph">
        <div
          v-for="kind in ['first-line', 'hanging', 'left', 'right'] as const"
          :key="kind"
          :class="[
            'sd-ruler__indent',
            `sd-ruler__indent--${kind}`,
            {
              'sd-ruler__indent--display-only': !isIndentEditable,
              'sd-ruler__indent--active': isIndentHighlighted(kind),
            },
          ]"
          aria-hidden="true"
          :data-superdoc-v2-ruler-indent="kind"
          :title="indentMarkerLabel(kind)"
          :style="indentMarkerStyle(kind)"
          @mousedown="(event) => handleIndentMouseDown(event, kind)"
          @mouseenter="hoveredIndent = kind"
          @mouseleave="hoveredIndent = null"
        ></div>
      </template>
      <div
        v-if="indentDrag"
        class="sd-page-ruler__drag-indicator v2-ruler__drag-indicator"
        :style="indentDragIndicatorStyle"
      ></div>

      <div
        v-if="showVerticalIndicator"
        class="sd-page-ruler__drag-indicator v2-ruler__drag-indicator"
        :class="{
          'sd-page-ruler__drag-indicator--horizontal v2-ruler__drag-indicator--horizontal':
            currentHandle && axisForSide(currentHandle.side) === 'vertical',
        }"
        :style="getDragIndicatorStyle"
      ></div>

      <template v-if="rulerDefinition">
        <div
          v-for="(tick, index) in rulerDefinition.ticks"
          :key="index"
          :class="[
            'sd-page-ruler__tick v2-ruler__tick',
            `sd-page-ruler__tick--${tick.size} v2-ruler__tick--${tick.size}`,
          ]"
          :style="getTickStyle(tick)"
        >
          <span
            v-if="tick.label !== undefined"
            :class="[
              'sd-page-ruler__numbering v2-ruler__numbering',
              { 'sd-page-ruler__numbering--edge-start v2-ruler__numbering--edge-start': tick.x === 0 },
            ]"
          >
            {{ tick.label }}
          </span>
        </div>
      </template>
    </div>
    <div class="sd-page-ruler__vertical v2-ruler__vertical" :style="verticalRulerStyle">
      <div
        class="sd-page-ruler__margin-handle v2-ruler__margin-handle sd-page-ruler__vertical-handle v2-ruler__vertical-handle"
        :class="{
          'sd-page-ruler__margin-handle--display-only v2-ruler__margin-handle--display-only': !isVerticalEditable,
        }"
        data-superdoc-v2-ruler-handle="top"
        @mousedown="(event) => handleMouseDown(event, 'top')"
        :style="getVerticalHandlePosition('top')"
      ></div>
      <div
        class="sd-page-ruler__margin-handle v2-ruler__margin-handle sd-page-ruler__vertical-handle v2-ruler__vertical-handle"
        :class="{
          'sd-page-ruler__margin-handle--display-only v2-ruler__margin-handle--display-only': !isVerticalEditable,
        }"
        data-superdoc-v2-ruler-handle="bottom"
        @mousedown="(event) => handleMouseDown(event, 'bottom')"
        :style="getVerticalHandlePosition('bottom')"
      ></div>
    </div>
  </div>
</template>

<style scoped>
.sd-page-ruler {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  position: relative;
  color: var(--sd-ui-ruler-text, #666);
}

.sd-page-ruler__drag-indicator {
  position: absolute;
  height: 0px;
  min-width: 1px;
  background-color: var(--sd-ui-ruler-guide, #aaa);
  top: 20px;
  z-index: 100;
}

.sd-page-ruler__drag-indicator--horizontal {
  width: 0px;
  min-height: 1px;
  height: 1px;
  left: 0;
}

.sd-page-ruler__margin-handle {
  width: 56px;
  min-width: 5px;
  max-width: 5px;
  background-color: var(--ruler-handle-color);
  height: 20px;
  cursor: grab;
  position: absolute;
  margin-left: -2px;
  border-radius: var(--sd-ui-ruler-handle-radius, 4px) var(--sd-ui-ruler-handle-radius, 4px) 0 0;
  transition: background-color 250ms ease;
  z-index: 10;
}

.sd-page-ruler__margin-handle--display-only {
  cursor: default;
  pointer-events: none;
  opacity: 0.6;
}

.sd-page-ruler__margin-handle:not(.sd-page-ruler__margin-handle--display-only):hover {
  background-color: var(--ruler-handle-active-color);
}

.sd-ruler__indent {
  position: absolute;
  width: 0;
  height: 0;
  margin-left: -5px;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  cursor: grab;
  z-index: 11;
  --ruler-indent-color: var(--sd-ui-ruler-indent-bg, #666);
}

.sd-ruler__indent--first-line {
  top: 0;
  border-top: 7px solid var(--ruler-indent-color);
}

.sd-ruler__indent--hanging {
  bottom: 4px;
  border-bottom: 6px solid var(--ruler-indent-color);
}

.sd-ruler__indent--hanging::before {
  content: '';
  position: absolute;
  left: -5px;
  top: -3px;
  width: 10px;
  height: 3px;
}

.sd-ruler__indent--right {
  bottom: 0;
  border-bottom: 7px solid var(--ruler-indent-color);
}

.sd-ruler__indent--left {
  bottom: 0;
  width: 10px;
  height: 4px;
  border: 0;
  box-sizing: border-box;
  background-color: var(--ruler-indent-color);
}

.sd-ruler__indent--left::before {
  content: '';
  position: absolute;
  left: 0;
  top: 4px;
  width: 10px;
  height: 3px;
}

.sd-ruler__indent--active {
  --ruler-indent-color: var(--ruler-handle-active-color);
}

.sd-ruler__indent--display-only {
  cursor: default;
  pointer-events: none;
  opacity: 0.6;
}

.sd-page-ruler__vertical {
  position: fixed;
  box-sizing: border-box;
  pointer-events: none;
  z-index: 20;
}

.sd-page-ruler__vertical-handle {
  width: 20px;
  min-width: 20px;
  max-width: 20px;
  height: 5px;
  margin-left: 0;
  margin-top: -2px;
  border-radius: 0 var(--sd-ui-ruler-handle-radius, 4px) var(--sd-ui-ruler-handle-radius, 4px) 0;
}

.sd-page-ruler__vertical-handle:not(.sd-page-ruler__margin-handle--display-only) {
  pointer-events: auto;
}

.sd-page-ruler__tick {
  pointer-events: none;
  user-select: none;
}

.sd-page-ruler__numbering {
  position: absolute;
  top: -16px;
  left: -2px;
  font-size: var(--sd-ui-font-size-50, 10px);
  pointer-events: none;
  user-select: none;
}

.sd-page-ruler__numbering--edge-start {
  left: 0;
}
</style>
