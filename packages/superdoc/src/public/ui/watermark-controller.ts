import type {
  HeaderFooterSlotAddress,
  SectionInfo,
  WatermarkInfo,
  WatermarksApplyInput,
  RetainedPictureWatermarkInput,
  WatermarkInput,
} from '@superdoc/document-api';
import type { SurfaceHandle, SurfaceRequest } from '../../core/types/index.js';
import type { CreateWatermarkSurfaceRuntime } from '../../core/internal-surface-opener.js';
import type { BrowserDocumentApi } from '../browser-document-api.js';
import type { FontFamilyOption, WatermarkHandle, WorkflowActionResult } from './types.js';
import { ENGLISH_WATERMARK_STRINGS, type WatermarkStrings } from './watermark-strings.js';
import type {
  WatermarkDialogModel,
  WatermarkDialogSnapshot,
  WatermarkPageVariant,
  WatermarkPreview,
} from './watermark-dialog-state.js';
import {
  createWatermarkDraft,
  getWatermarkDraftError,
  patchWatermarkDraft,
  toWatermarkInput,
} from './watermark-draft.js';

interface WatermarkEditor {
  doc: Pick<BrowserDocumentApi, 'watermarks' | 'sections'>;
  host?: {
    watermarkPreview?(input: {
      watermark: WatermarkInput | RetainedPictureWatermarkInput;
      sectionId?: string;
      expectedRevision?: string;
    }): Promise<WatermarkPreview>;
    events?: { subscribe(listener: (event: { type: string }) => void): () => void };
  };
}

interface WatermarkControllerOptions {
  getEditor(): WatermarkEditor | null;
  getMode(): string | null;
  getFonts(): readonly FontFamilyOption[];
  getContainer?(): HTMLElement | null;
  getStrings?(): WatermarkStrings | undefined;
  openSurface: ((request: SurfaceRequest) => SurfaceHandle) | null;
  /**
   * Supplies the built-in dialog. The full SuperDoc provides it, so this
   * controller, and `superdoc/ui` with it, never imports the Vue dialog.
   */
  createSurfaceRuntime: CreateWatermarkSurfaceRuntime | null;
  announce?(message: string): void;
}

const LOCATION_KEYS = {
  default: 'watermark.locationDefaultPages',
  first: 'watermark.locationFirstPage',
  even: 'watermark.locationEvenPages',
} as const;

function scopeSlots(
  sections: SectionInfo[],
  sectionId: string | null,
  variant: WatermarkPageVariant,
): HeaderFooterSlotAddress[] {
  return sections
    .filter((section) => sectionId == null || section.address.sectionId === sectionId)
    .flatMap((section) => {
      const variants: HeaderFooterSlotAddress['variant'][] =
        variant === 'all'
          ? [
              'default',
              ...(section.titlePage ? ['first' as const] : []),
              ...(section.oddEvenHeadersFooters ? ['even' as const] : []),
            ]
          : [variant];
      return variants.map((variant) => ({
        kind: 'headerFooterSlot' as const,
        section: section.address,
        headerFooterKind: 'header' as const,
        variant,
      }));
    });
}

function slotKey(slot: HeaderFooterSlotAddress): string {
  return `${slot.section.sectionId}:${slot.variant}`;
}

class WatermarkFailure extends Error {}

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

function failureMessage(error: unknown, t: WatermarkStrings['t']): string {
  if (error instanceof WatermarkFailure) return error.message;
  console.warn('[SuperDoc] Watermark operation failed.', error);
  return errorCode(error) === 'REVISION_MISMATCH' ? t('watermark.stale') : t('watermark.updateFailedRetry');
}

let titleSequence = 0;

export function createWatermarkController(options: WatermarkControllerOptions): WatermarkHandle & { destroy(): void } {
  const surface = options.createSurfaceRuntime?.(options.getContainer) ?? null;
  const strings = (): WatermarkStrings => options.getStrings?.() ?? ENGLISH_WATERMARK_STRINGS;
  const t: WatermarkStrings['t'] = (key, params) => strings().t(key, params);
  const workflowOptions = {
    ...options,
    announce: (message: string) => {
      surface?.announce(message, strings().lang);
      options.announce?.(message);
    },
  };
  let active: { handle: SurfaceHandle; dispose(): void } | null = null;
  let destroyed = false;
  let openGeneration = 0;

  function close(): void {
    const previous = active;
    active = null;
    previous?.dispose();
    previous?.handle.close();
  }

  function open(): WorkflowActionResult {
    if (destroyed) return { ok: false, reason: 'not-ready' };
    const editor = options.getEditor();
    if (!editor) return { ok: false, reason: 'not-ready' };
    if (!editor.doc?.watermarks?.list || !editor.doc.sections?.list)
      return { ok: false, reason: 'document-api-unavailable' };
    if (!options.openSurface || !surface || !editor.doc.watermarks.apply || !editor.host?.watermarkPreview) {
      return { ok: false, reason: 'operation-unavailable' };
    }
    const generation = ++openGeneration;
    const titleId = `sd-watermark-title-${++titleSequence}`;
    const restoreFocus = surface.captureFocusReturn();
    close();
    surface.mount();
    const workflow = createDialogWorkflow(editor, workflowOptions, t, () => {
      if (active?.handle === handle) close();
    });
    let handle: SurfaceHandle;
    try {
      handle = options.openSurface({
        mode: 'dialog',
        ariaLabel: t('watermark.dialogTitle'),
        ariaLabelledBy: titleId,
        component: surface.component,
        props: { model: workflow.model, strings: strings(), titleId },
        dialog: { maxWidth: 700 },
      });
    } catch {
      workflow.dispose();
      return { ok: false, reason: 'operation-unavailable' };
    }
    active = { handle, dispose: workflow.dispose };
    void handle.result.then((outcome) => {
      workflow.dispose();
      if (active?.handle === handle) active = null;
      if (outcome.status === 'closed' || outcome.status === 'submitted') {
        void restoreFocus(() => !destroyed && generation === openGeneration && active === null);
      }
    });
    void workflow.model.reload();
    return { ok: true };
  }

  return {
    open,
    close,
    destroy() {
      destroyed = true;
      close();
      surface?.destroy();
    },
  };
}

function createDialogWorkflow(
  editor: WatermarkEditor,
  options: WatermarkControllerOptions,
  t: WatermarkStrings['t'],
  onSuccess: () => void,
) {
  const staleMessage = () => t('watermark.stale');
  const listeners = new Set<(snapshot: WatermarkDialogSnapshot) => void>();
  let alive = true;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let catalog: WatermarkInfo[] = [];
  let sections: SectionInfo[] = [];
  let revision = '';
  let originalDraft = JSON.stringify(createWatermarkDraft(undefined, t));
  let preparedInput: WatermarksApplyInput | null = null;
  let snapshot: WatermarkDialogSnapshot = {
    phase: 'loading',
    draft: createWatermarkDraft(undefined, t),
    sections: [],
    sectionId: null,
    variant: 'all',
    items: [],
    selectedIds: [],
    fonts: [...options.getFonts()],
    dirty: false,
    canApply: false,
    error: null,
    stale: false,
    readonlyReason: null,
    impact: '',
    impactDetails: [],
    preview: null,
  };

  const current = (token: number) => alive && token === generation && options.getEditor() === editor;
  const editable = () => options.getMode() === 'editing';
  function publish(patch: Partial<WatermarkDialogSnapshot>): void {
    if (!alive) return;
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener(snapshot);
  }
  function invalidate(): number {
    clearTimeout(timer);
    preparedInput = null;
    return ++generation;
  }
  function location(slot: HeaderFooterSlotAddress): string {
    const section = sections.find((item) => item.address.sectionId === slot.section.sectionId);
    const inactive =
      slot.variant === 'first'
        ? !section?.titlePage
        : slot.variant === 'even'
          ? !section?.oddEvenHeadersFooters
          : false;
    const location = t(LOCATION_KEYS[slot.variant], { number: (section?.index ?? 0) + 1 });
    return inactive ? t('watermark.locationInactive', { location }) : location;
  }
  function scopedItems(): WatermarkInfo[] {
    if (snapshot.sectionId == null && snapshot.variant === 'all') return catalog;
    const keys = new Set(scopeSlots(sections, snapshot.sectionId, snapshot.variant).map(slotKey));
    return catalog.filter((item) => item.effectiveIn.some((slot) => keys.has(slotKey(slot))));
  }
  function publishCatalog(): void {
    publish({
      items: scopedItems().map((item) => ({
        id: item.watermarkId,
        label: item.watermark.kind === 'text' ? item.watermark.text : t('watermark.pictureWatermark'),
        locations: item.effectiveIn.map(location).join('; '),
      })),
    });
  }
  function buildInput(): WatermarksApplyInput {
    const target =
      snapshot.sectionId == null && snapshot.variant === 'all'
        ? { kind: 'document' as const }
        : { kind: 'headerFooterSlots' as const, slots: scopeSlots(sections, snapshot.sectionId, snapshot.variant) };
    if (snapshot.draft.kind === 'none') return { target, action: 'remove', watermarkIds: snapshot.selectedIds };
    const watermark = toWatermarkInput(snapshot.draft);
    if (snapshot.selectedIds.length)
      return { target, action: 'replace', watermarkIds: snapshot.selectedIds, watermark };
    if ('source' in watermark) throw new WatermarkFailure(t('watermark.pictureReplaceRequired'));
    return { target, action: 'insert', watermark };
  }
  function rejectReceipt(result: { success: boolean; failure?: { code?: string; message?: string } }): boolean {
    if (result.success) return false;
    const stale = result.failure?.code === 'REVISION_MISMATCH';
    if (!stale) console.warn('[SuperDoc] Watermark change was rejected.', result.failure);
    publish({
      stale,
      phase: 'editing',
      canApply: false,
      error: stale ? staleMessage() : t('watermark.updateFailed'),
    });
    return true;
  }
  async function prepare(token: number): Promise<void> {
    try {
      const error = getWatermarkDraftError(snapshot.draft, t);
      if (error !== null) {
        publish({ phase: 'editing', error, canApply: false, preview: null });
        return;
      }
      const input = snapshot.draft.kind === 'none' && !snapshot.selectedIds.length ? null : buildInput();
      const preview =
        snapshot.draft.kind === 'none'
          ? null
          : await editor.host!.watermarkPreview!({
              watermark: toWatermarkInput(snapshot.draft),
              sectionId: snapshot.sectionId ?? sections[0]?.address.sectionId,
              expectedRevision: revision,
            });
      if (!current(token)) return;
      if (!input || !snapshot.dirty || !editable()) {
        publish({ phase: 'editing', preview, canApply: false, error: null });
        return;
      }
      const receipt = await editor.doc.watermarks.apply(input, { expectedRevision: revision, dryRun: true });
      if (!current(token)) return;
      if (!receipt.success) {
        rejectReceipt(receipt);
        return;
      }
      preparedInput = input;
      const affected = receipt.affectedSlots.map(location);
      publish({
        phase: 'editing',
        preview,
        error: null,
        canApply: affected.length > 0 && !snapshot.stale && editable(),
        impact: affected.length
          ? t('watermark.impactChanges', {
              locations:
                affected.length > 3
                  ? t('watermark.impactLocationCount', { count: affected.length })
                  : affected.join('; '),
            })
          : t('watermark.impactNone'),
        impactDetails: affected.length > 3 ? affected : [],
      });
    } catch (error) {
      if (current(token))
        publish({ phase: 'editing', error: failureMessage(error, t), canApply: false, preview: null });
    }
  }
  function schedulePreview(): void {
    const token = invalidate();
    publish({ phase: 'previewing', canApply: false, error: null, impact: '', impactDetails: [], preview: null });
    timer = setTimeout(() => {
      void prepare(token);
    }, 120);
  }

  const model: WatermarkDialogModel = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot);
      return () => {
        listeners.delete(listener);
      };
    },
    async reload() {
      const token = invalidate();
      publish({ phase: 'loading', canApply: false, stale: false, error: null, impactDetails: [], preview: null });
      try {
        const [marks, sectionList] = await Promise.all([editor.doc.watermarks.list(), editor.doc.sections.list()]);
        if (!current(token)) return;
        if (marks.items.length !== marks.total || sectionList.items.length !== sectionList.total)
          throw new WatermarkFailure(t('watermark.scopeLoadFailed'));
        if (sectionList.evaluatedRevision && sectionList.evaluatedRevision !== marks.evaluatedRevision)
          throw new WatermarkFailure(staleMessage());
        catalog = marks.items;
        sections = sectionList.items;
        revision = marks.evaluatedRevision;
        const available = scopedItems();
        const selected = available.length === 1 ? available[0] : undefined;
        const draft = createWatermarkDraft(selected, t);
        originalDraft = JSON.stringify(draft);
        publish({
          draft,
          dirty: false,
          selectedIds: selected ? [selected.watermarkId] : [],
          sections: sections.map((item) => ({
            id: item.address.sectionId,
            label: t('watermark.sectionLabel', { number: item.index + 1 }),
          })),
          readonlyReason: editable()
            ? null
            : options.getMode() === 'suggesting'
              ? t('watermark.readonlySuggesting')
              : t('watermark.readonly'),
          impact: available.length > 1 ? t('watermark.selectCopies') : '',
        });
        publishCatalog();
        await prepare(token);
      } catch (error) {
        if (current(token)) publish({ phase: 'editing', error: failureMessage(error, t), canApply: false });
      }
    },
    patchDraft(patch) {
      if (!alive || snapshot.phase === 'loading' || snapshot.phase === 'applying' || !editable()) return;
      const draft = patchWatermarkDraft(snapshot.draft, patch);
      publish({ draft, dirty: JSON.stringify(draft) !== originalDraft });
      schedulePreview();
    },
    setScope(sectionId, variant) {
      if (!alive || snapshot.phase === 'loading' || snapshot.phase === 'applying') return;
      if (sectionId != null && !sections.some((item) => item.address.sectionId === sectionId)) return;
      publish({ sectionId, variant });
      publishCatalog();
      const available = scopedItems();
      const visible = new Set(available.map((item) => item.watermarkId));
      let selectedIds = snapshot.selectedIds.filter((id) => visible.has(id));
      if (snapshot.dirty && snapshot.draft.kind === 'none' && !selectedIds.length && available.length === 1) {
        selectedIds = [available[0].watermarkId];
      }
      publish({ selectedIds });
      if (!snapshot.dirty) {
        model.selectWatermarks(available.length === 1 ? [available[0].watermarkId] : []);
      } else schedulePreview();
    },
    selectWatermarks(ids) {
      if (!alive || snapshot.phase === 'loading' || snapshot.phase === 'applying') return;
      const available = scopedItems();
      const selectedIds = [...new Set(ids)].filter((id) => available.some((item) => item.watermarkId === id));
      const draft = createWatermarkDraft(
        available.find((item) => item.watermarkId === selectedIds[0]),
        t,
      );
      originalDraft = JSON.stringify(draft);
      publish({ selectedIds, draft, dirty: false });
      schedulePreview();
    },
    async apply() {
      if (!alive || !snapshot.canApply || !preparedInput || !editable() || options.getEditor() !== editor) return;
      const input = preparedInput;
      const token = invalidate();
      publish({ phase: 'applying', canApply: false, error: null });
      options.announce?.(t('watermark.announceApplying'));
      try {
        const receipt = await editor.doc.watermarks.apply(input, { expectedRevision: revision });
        if (!current(token)) {
          options.announce?.(receipt.success ? t('watermark.announceUpdated') : t('watermark.updateFailed'));
          return;
        }
        if (rejectReceipt(receipt)) return;
        options.announce?.(input.action === 'remove' ? t('watermark.announceRemoved') : t('watermark.announceUpdated'));
        onSuccess();
      } catch (error) {
        if (current(token)) publish({ phase: 'editing', error: failureMessage(error, t), canApply: false });
        else options.announce?.(failureMessage(error, t));
      }
    },
  };

  const stopEvents = editor.host?.events?.subscribe((event) => {
    if (!alive || snapshot.phase === 'applying') return;
    if (event.type === 'collaboration:document-replaced') {
      invalidate();
      publish({ phase: 'editing', stale: true, canApply: false, error: staleMessage() });
      return;
    }
    if (!['document:mutated', 'mutation:committed', 'collaboration:remote-changed'].includes(event.type)) return;
    invalidate();
    if (snapshot.dirty) publish({ phase: 'editing', stale: true, canApply: false, error: staleMessage() });
    else
      timer = setTimeout(() => {
        void model.reload();
      }, 120);
  });
  return {
    model,
    dispose() {
      alive = false;
      invalidate();
      stopEvents?.();
      listeners.clear();
    },
  };
}
