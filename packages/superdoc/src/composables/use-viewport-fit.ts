import { onBeforeUnmount, nextTick, watch, type Ref } from 'vue';
import { DOCX, PDF } from '@superdoc/common';
import { PDF_TO_CSS_UNITS } from '../core/pdf/helpers/constants.js';
import { isFiniteNumber } from '../helpers/is-finite-number.js';
import type {
  RuntimeDocument,
  SuperDocFitWidthOptions,
  SuperDocViewportMetrics,
  SuperDocZoomConfig,
  SuperDocZoomMode,
} from '../core/types/index.js';
import type { PageMetricsPage, PageMetricsSnapshot } from '../public/ui/page-metrics.js';

export type ResolvedFitWidthOptions = Required<SuperDocFitWidthOptions>;

type PageWidthSnapshot = Partial<Pick<PageMetricsSnapshot, 'widestPageWidthPx'>> & {
  pages?: ReadonlyArray<{ base?: Partial<Pick<PageMetricsPage['base'], 'widthPx'>> } | null | undefined>;
};

type EditorPageGeometry = {
  pageMetrics?: { getSnapshot?: () => PageWidthSnapshot | null | undefined } | null;
  getPages?: () => Array<{ size?: { w?: unknown } } | null | undefined> | null | undefined;
  getPageStyles?: () => { pageSize?: { width?: unknown } } | null | undefined;
};

type ViewportFitEventName = 'editorCreate' | 'pagination-update' | 'pdf:document-ready';

interface ViewportFitSuperDoc {
  config?: { zoom?: Pick<SuperDocZoomConfig, 'fitWidth'> | null } | null;
  activeEditor?: EditorPageGeometry | null;
  emit(event: 'zoomChange', payload: { zoom: number; mode: 'fit-width' }): unknown;
  emit(event: 'viewport-change', payload: SuperDocViewportMetrics): unknown;
  on?(event: ViewportFitEventName, listener: () => void): unknown;
  off?(event: ViewportFitEventName, listener: () => void): unknown;
}

interface UseViewportFitOptions {
  getSuperdoc: () => ViewportFitSuperDoc | null | undefined;
  superdocContainerWidth: Readonly<Ref<number>>;
  isReady: Readonly<Ref<boolean>>;
  activeZoom: Ref<number>;
  zoomMode: Readonly<Ref<SuperDocZoomMode>>;
  viewportMetrics: Ref<SuperDocViewportMetrics | null>;
  showCommentsSidebar?: Readonly<Ref<unknown>>;
  rightSidebarRef?: Readonly<Ref<HTMLElement | null>>;
  superdocRoot: Readonly<Ref<HTMLElement | null>>;
  documents?: Readonly<Ref<readonly RuntimeDocument[]>>;
}

const CSS_PX_PER_INCH = 96;
const SIDEBAR_SELECTOR = '.superdoc__right-sidebar';
const PDF_PAGE_SELECTOR = '.sd-pdf-viewer-page';

export const FIT_WIDTH_DEFAULTS = Object.freeze({
  min: 10,
  max: 100,
  padding: 0,
});

export const resolveFitWidthOptions = (rawFitConfig: unknown): ResolvedFitWidthOptions => {
  const raw: { min?: unknown; max?: unknown; padding?: unknown } =
    rawFitConfig && typeof rawFitConfig === 'object' ? rawFitConfig : {};
  const positiveOr = (value: unknown, fallback: number): number =>
    isFiniteNumber(value) && value > 0 ? value : fallback;
  const min = positiveOr(raw.min, FIT_WIDTH_DEFAULTS.min);
  const max = positiveOr(raw.max, FIT_WIDTH_DEFAULTS.max);
  const padding = isFiniteNumber(raw.padding) && raw.padding >= 0 ? raw.padding : FIT_WIDTH_DEFAULTS.padding;

  return {
    min: Math.min(min, max),
    max: Math.max(min, max),
    padding,
  };
};

export const computeFitZoom = (availableWidth: number, documentWidth: number): number | null => {
  if (!(availableWidth > 0) || !(documentWidth > 0)) return null;
  return Math.round((availableWidth / documentWidth) * 100);
};

export const computeAppliedFitZoom = (
  availableWidth: number,
  documentWidth: number,
  options: ResolvedFitWidthOptions,
): number | null => {
  const padded = computeFitZoom(availableWidth - options.padding, documentWidth);
  if (padded === null) return null;
  return Math.max(1, Math.round(Math.min(options.max, Math.max(options.min, padded))));
};

export const normalizePdfPageMeasurement = (
  measured: number,
  scaleFactor: number,
  zoomFactor: number,
): number | null => {
  if (!(measured > 0)) return null;
  if (Number.isFinite(scaleFactor) && scaleFactor > 0) {
    return (measured / scaleFactor) * PDF_TO_CSS_UNITS;
  }
  return zoomFactor > 0 ? measured / zoomFactor : measured;
};

const resolveV2WidestPageWidth = (snapshot: PageWidthSnapshot | null | undefined): number => {
  if (!snapshot || typeof snapshot !== 'object') return 0;
  const published = snapshot.widestPageWidthPx;
  if (isFiniteNumber(published)) return published;
  let widestPage = 0;
  const pages = snapshot.pages;
  if (Array.isArray(pages)) {
    for (const page of pages) {
      const width = page?.base?.widthPx;
      if (isFiniteNumber(width) && width > widestPage) {
        widestPage = width;
      }
    }
  }
  return widestPage;
};

export const resolveEditorPageWidth = (editor: EditorPageGeometry | null | undefined): number | null => {
  if (!editor) return null;

  let widestPage = 0;
  try {
    widestPage = resolveV2WidestPageWidth(editor.pageMetrics?.getSnapshot?.());
  } catch {
    widestPage = 0;
  }
  if (widestPage > 0) return widestPage;

  try {
    const pages = editor.getPages?.();
    if (Array.isArray(pages)) {
      for (const page of pages) {
        const width = page?.size?.w;
        if (isFiniteNumber(width) && width > widestPage) {
          widestPage = width;
        }
      }
    }
  } catch {
    widestPage = 0;
  }
  if (widestPage > 0) return widestPage;

  let pageStyles: ReturnType<NonNullable<EditorPageGeometry['getPageStyles']>> = null;
  try {
    pageStyles = editor.getPageStyles?.() ?? null;
  } catch {
    pageStyles = null;
  }
  const pageWidthInches = pageStyles?.pageSize?.width;
  if (isFiniteNumber(pageWidthInches) && pageWidthInches > 0) {
    return pageWidthInches * CSS_PX_PER_INCH;
  }
  return null;
};

export function useViewportFit({
  getSuperdoc,
  superdocContainerWidth,
  isReady,
  activeZoom,
  zoomMode,
  viewportMetrics,
  showCommentsSidebar,
  rightSidebarRef,
  superdocRoot,
  documents,
}: UseViewportFitOptions) {
  const resolvePdfPageWidth = (): number | null => {
    const docs = documents?.value ?? [];
    if (!docs.some((doc) => doc?.type === PDF)) return null;
    const root = superdocRoot.value;
    if (!root?.querySelectorAll) return null;
    let widest = 0;
    for (const page of Array.from(root.querySelectorAll(PDF_PAGE_SELECTOR))) {
      const measured = Number(page.clientWidth) || Number(page.getBoundingClientRect?.().width) || 0;
      let scaleFactor = NaN;
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        scaleFactor = Number.parseFloat(window.getComputedStyle(page).getPropertyValue('--scale-factor'));
      }
      const zoomFactor = (activeZoom.value ?? 100) / 100;
      const normalized = normalizePdfPageMeasurement(measured, scaleFactor, zoomFactor);
      if (normalized !== null && normalized > widest) widest = normalized;
    }
    return widest > 0 ? widest : null;
  };

  const resolveBaseDocumentWidth = (): number | null => {
    const superdoc = getSuperdoc();
    if (!superdoc) return null;
    const widths: number[] = [];

    const docs = documents?.value ?? [];
    for (const doc of docs) {
      if (doc?.type !== DOCX) continue;
      const width = resolveEditorPageWidth(doc.getEditor?.());
      if (width !== null) widths.push(width);
    }
    if (widths.length === 0) {
      const width = resolveEditorPageWidth(superdoc.activeEditor);
      if (width !== null) widths.push(width);
    }

    const pdfWidth = resolvePdfPageWidth();
    if (pdfWidth !== null) widths.push(pdfWidth);

    if (widths.length > 0) return Math.max(...widths);

    if (superdoc.activeEditor) {
      const docEl = superdocRoot.value?.querySelector?.('.superdoc__document');
      const measured = Number(docEl?.clientWidth) || Number(docEl?.getBoundingClientRect?.().width) || 0;
      if (measured > 0) {
        const zoomFactor = (activeZoom.value ?? 100) / 100;
        return zoomFactor > 0 ? measured / zoomFactor : measured;
      }
    }

    return null;
  };

  const resolveSidebarWidth = (): number => {
    if (!showCommentsSidebar?.value) return 0;
    const sidebarEl = rightSidebarRef?.value ?? superdocRoot.value?.querySelector?.<HTMLElement>(SIDEBAR_SELECTOR);
    const measured = Number(sidebarEl?.offsetWidth) || Number(sidebarEl?.getBoundingClientRect?.().width) || 0;
    return measured > 0 ? measured : 0;
  };

  const applyFitWidth = (superdoc: ViewportFitSuperDoc, metrics: SuperDocViewportMetrics): void => {
    const options = resolveFitWidthOptions(superdoc.config?.zoom?.fitWidth);
    const target = computeAppliedFitZoom(metrics.availableWidth, metrics.documentWidth, options);
    if (target === null) return;
    if (target === activeZoom.value) return;
    activeZoom.value = target;
    superdoc.emit('zoomChange', { zoom: target, mode: 'fit-width' });
  };

  const evaluateViewport = (): void => {
    const superdoc = getSuperdoc();
    if (!superdoc) return;

    const containerWidth = superdocContainerWidth.value;
    if (!(containerWidth > 0)) return;
    if (!isReady.value) return;

    const documentWidth = resolveBaseDocumentWidth();
    if (documentWidth === null) return;

    const availableWidth = containerWidth - resolveSidebarWidth();
    const fitZoom = computeFitZoom(availableWidth, documentWidth);
    if (fitZoom === null) return;

    const metrics = Object.freeze({ availableWidth, documentWidth, fitZoom });

    const previous = viewportMetrics.value;
    const fieldsChanged =
      !previous ||
      previous.availableWidth !== availableWidth ||
      previous.documentWidth !== documentWidth ||
      previous.fitZoom !== fitZoom;
    if (fieldsChanged) {
      viewportMetrics.value = metrics;
    }

    const fitChanged =
      !previous || previous.fitZoom !== fitZoom || Math.round(previous.documentWidth) !== Math.round(documentWidth);
    if (fitChanged) {
      superdoc.emit('viewport-change', metrics);
    }

    if (zoomMode.value === 'fit-width') {
      applyFitWidth(superdoc, metrics);
    }
  };

  watch(superdocContainerWidth, () => {
    void nextTick(() => evaluateViewport());
  });
  watch(isReady, (ready) => {
    if (ready) evaluateViewport();
  });
  watch(zoomMode, (mode) => {
    if (mode === 'fit-width') evaluateViewport();
  });
  if (showCommentsSidebar) {
    watch(showCommentsSidebar, () => {
      void nextTick(() => evaluateViewport());
    });
  }

  const handleEditorCreate = () => {
    void nextTick(() => evaluateViewport());
  };
  const handlePaginationUpdate = () => {
    void nextTick(() => evaluateViewport());
  };
  const handlePdfDocumentReady = () => {
    void nextTick(() => evaluateViewport());
  };

  const superdocAtSetup = getSuperdoc();
  superdocAtSetup?.on?.('editorCreate', handleEditorCreate);
  superdocAtSetup?.on?.('pagination-update', handlePaginationUpdate);
  superdocAtSetup?.on?.('pdf:document-ready', handlePdfDocumentReady);
  onBeforeUnmount(() => {
    superdocAtSetup?.off?.('editorCreate', handleEditorCreate);
    superdocAtSetup?.off?.('pagination-update', handlePaginationUpdate);
    superdocAtSetup?.off?.('pdf:document-ready', handlePdfDocumentReady);
  });

  return { evaluateViewport };
}
