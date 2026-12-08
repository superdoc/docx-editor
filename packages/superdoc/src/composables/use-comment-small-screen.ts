import { onBeforeUnmount, ref, type Ref } from 'vue';
import { findEditorContainer, isMeasurableElement, measureElementWidth } from '../helpers/editor-container.js';
import {
  COMMENTS_SIDEBAR_MIN_WIDTH_PX,
  DEFAULT_COMMENTS_LAYOUT,
  DEFAULT_COMMENTS_MIN_GUTTER_PX,
  DEFAULT_COMMENTS_SIDEBAR_LANE_PX,
  DEFAULT_DOCUMENT_VISIBLE_MIN_WIDTH_PX,
} from '../helpers/comment-small-screen.js';
import { isFiniteNumber } from '../helpers/is-finite-number.js';
import type { CommentsConfig, CommentsLayout } from '../core/types/index.js';

interface UseCommentSmallScreenOptions {
  commentsModuleConfig: Readonly<Ref<CommentsConfig | null | undefined>>;
  superdocRoot: Readonly<Ref<HTMLElement | null>>;
  layers: Readonly<Ref<HTMLElement | null>>;
  onLayoutResolved?: (compact: boolean) => void;
}

const SUPERDOC_DOCUMENT_SELECTOR = '.superdoc__document';

const isValidCompactBreakpoint = (value: unknown): value is number => {
  return isFiniteNumber(value) && value >= 0;
};
const getRequiredSidebarWidth = (documentWidth: number): number => {
  return documentWidth + DEFAULT_COMMENTS_SIDEBAR_LANE_PX + DEFAULT_COMMENTS_MIN_GUTTER_PX;
};

export function useCommentSmallScreen({
  commentsModuleConfig,
  superdocRoot,
  layers,
  onLayoutResolved,
}: UseCommentSmallScreenOptions) {
  const isCompactCommentsMode = ref(false);

  let commentsContainerResizeObserver: ResizeObserver | null = null;
  let compactMeasurementTarget: HTMLElement | null = null;
  let documentWidthResizeObserver: ResizeObserver | null = null;
  let documentWidthTargets: HTMLElement[] = [];

  const resolveCompactMeasurementTarget = (): HTMLElement | null => {
    const target = commentsModuleConfig.value?.responsive?.target;
    if (isMeasurableElement(target)) return target;
    if (typeof target === 'string' && target.trim().length > 0 && typeof document !== 'undefined') {
      let selected: Element | null = null;
      try {
        selected = document.querySelector(target.trim());
      } catch {
        selected = null;
      }
      if (isMeasurableElement(selected)) return selected;
    }
    return findEditorContainer(superdocRoot.value);
  };

  const ensureCompactMeasurementObserver = (): void => {
    const ResizeObserverClass = typeof window !== 'undefined' ? window.ResizeObserver : undefined;
    if (typeof ResizeObserverClass === 'undefined') return;
    const nextTarget = resolveCompactMeasurementTarget();
    if (nextTarget === compactMeasurementTarget) return;

    if (commentsContainerResizeObserver) {
      commentsContainerResizeObserver.disconnect();
      commentsContainerResizeObserver = null;
    }

    compactMeasurementTarget = nextTarget;
    if (!compactMeasurementTarget) return;

    commentsContainerResizeObserver = new ResizeObserverClass(() => {
      recalculateCompactCommentsMode();
    });
    commentsContainerResizeObserver.observe(compactMeasurementTarget);
  };

  const getAvailableCommentsContainerWidth = (): number => {
    ensureCompactMeasurementObserver();
    return measureElementWidth(compactMeasurementTarget);
  };

  const ensureDocumentWidthObserver = (): void => {
    const ResizeObserverClass = typeof window !== 'undefined' ? window.ResizeObserver : undefined;
    if (typeof ResizeObserverClass === 'undefined') return;

    const root = superdocRoot.value;
    const documentElement = root?.querySelector?.(SUPERDOC_DOCUMENT_SELECTOR) ?? null;
    const nextTargets = [layers.value, documentElement].filter(
      (el, index, all): el is HTMLElement => el instanceof HTMLElement && all.indexOf(el) === index,
    );

    const sameTargets =
      nextTargets.length === documentWidthTargets.length &&
      nextTargets.every((el, index) => el === documentWidthTargets[index]);
    if (sameTargets) return;

    if (documentWidthResizeObserver) {
      documentWidthResizeObserver.disconnect();
      documentWidthResizeObserver = null;
    }
    documentWidthTargets = nextTargets;
    if (!nextTargets.length) return;

    const observer = new ResizeObserverClass(() => {
      recalculateCompactCommentsMode();
    });
    documentWidthResizeObserver = observer;
    nextTargets.forEach((el) => observer.observe(el));
  };

  const getMeasuredDocumentWidth = (): number => {
    ensureDocumentWidthObserver();
    const root = superdocRoot.value;
    const documentElement = root?.querySelector?.(SUPERDOC_DOCUMENT_SELECTOR);
    const layersElement = layers.value;
    const measuredFromDocument = Number(
      documentElement?.clientWidth ?? documentElement?.getBoundingClientRect?.().width ?? 0,
    );
    if (Number.isFinite(measuredFromDocument) && measuredFromDocument > 0) {
      return measuredFromDocument;
    }
    const measuredFromLayers = Number(
      layersElement?.clientWidth ?? layersElement?.getBoundingClientRect?.().width ?? 0,
    );
    if (Number.isFinite(measuredFromLayers) && measuredFromLayers > 0) {
      return measuredFromLayers;
    }
    return DEFAULT_DOCUMENT_VISIBLE_MIN_WIDTH_PX;
  };

  const resolveCompactCommentsMode = (
    requestedLayout?: CommentsLayout,
    fallback = isCompactCommentsMode.value,
  ): boolean => {
    const width = getAvailableCommentsContainerWidth();

    const commentsConfig = commentsModuleConfig.value;
    const layout = requestedLayout ?? commentsConfig?.layout ?? DEFAULT_COMMENTS_LAYOUT;
    if (layout === 'inline') return true;
    if (!(width > 0)) return layout === 'sidebar' ? false : fallback;
    if (width < COMMENTS_SIDEBAR_MIN_WIDTH_PX) return true;
    if (layout === 'sidebar') return false;

    const configuredBreakpoint = commentsConfig?.responsive?.breakpoint;
    if (isValidCompactBreakpoint(configuredBreakpoint)) {
      return width < configuredBreakpoint;
    }

    const measuredDocumentWidth = getMeasuredDocumentWidth();
    const requiredWidth = getRequiredSidebarWidth(measuredDocumentWidth);
    return width < requiredWidth;
  };

  const recalculateCompactCommentsMode = (): void => {
    isCompactCommentsMode.value = resolveCompactCommentsMode();
    onLayoutResolved?.(isCompactCommentsMode.value);
  };

  onBeforeUnmount(() => {
    if (commentsContainerResizeObserver) {
      commentsContainerResizeObserver.disconnect();
      commentsContainerResizeObserver = null;
    }
    compactMeasurementTarget = null;
    if (documentWidthResizeObserver) {
      documentWidthResizeObserver.disconnect();
      documentWidthResizeObserver = null;
    }
    documentWidthTargets = [];
  });

  return {
    isCompactCommentsMode,
    recalculateCompactCommentsMode,
    resolveCompactCommentsMode,
    ensureCompactMeasurementObserver,
  };
}
