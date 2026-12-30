import { isPlainObject } from '../../../helpers/object-guards.js';

interface ReferenceDocumentApi {
  selection?: {
    current?: (input?: unknown) => unknown;
  };
  toc?: {
    list?: () => unknown;
    update?: (input: unknown) => unknown;
  };
  fields?: {
    list?: () => unknown;
    rebuild?: (input: unknown) => unknown;
    insert?: (input: unknown) => unknown;
  };
  index?: {
    list?: () => unknown;
    rebuild?: (input: unknown) => unknown;
  };
}

interface SessionShortcutRouteResult {
  handled: boolean;
  reason?: string;
}

type RouteReturn = SessionShortcutRouteResult | boolean;

interface SessionShortcutRoutes {
  toggleTrackedChanges?: () => RouteReturn;
  focusToolbar?: () => RouteReturn;
  focusHeaderFooter?: (region: 'header' | 'footer') => RouteReturn;
  exitSession?: () => RouteReturn;
  updateFields?: () => RouteReturn;
  insertPageField?: (kind: 'page' | 'numpages') => RouteReturn;
}

interface PageNumberCommandRoute {
  isEnabled: () => boolean;
  execute: () => Promise<unknown>;
}

interface CreateV2SessionShortcutRoutesDeps {
  documentMode?: {
    get: () => string | null | undefined;
    set: (mode: 'editing' | 'suggesting') => void;
  };
  resolveToolbarElement: () => HTMLElement | null | undefined;
  releaseDocumentFocus?: () => boolean;
  getDocumentApi: () => ReferenceDocumentApi | null | undefined;
  refreshFields?: () => Promise<boolean>;
  runReferenceMutation?: (
    memberPath: 'toc.update' | 'fields.rebuild' | 'index.rebuild' | 'fields.insert',
    input: unknown,
  ) => unknown;
  captureTotalPageCountContext?: () => (() => boolean) | null;
  pageNumberCommand?: PageNumberCommandRoute;
}

const TOOLBAR_FOCUS_SELECTOR = '.superdoc-toolbar';

function listItems(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object' && Array.isArray((result as { items?: unknown[] }).items)) {
    return (result as { items: unknown[] }).items;
  }
  return [];
}

function targetOf(item: unknown): unknown {
  if (item && typeof item === 'object') {
    const record = item as Record<string, unknown>;
    return record.target ?? record.address ?? record.handle ?? item;
  }
  return item;
}

function isFn(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === 'function';
}

function isPromiseLike(value: unknown): value is Promise<unknown> {
  return Boolean(value && typeof value === 'object' && typeof (value as { then?: unknown }).then === 'function');
}

function isTextTarget(value: unknown): value is { kind: 'text'; segments: unknown[]; story?: unknown } {
  return isPlainObject(value) && value.kind === 'text' && Array.isArray(value.segments) && value.segments.length > 0;
}

function isHeaderFooterStory(story: unknown): boolean {
  return (
    isPlainObject(story) &&
    story.kind === 'story' &&
    (story.storyType === 'headerFooterSlot' || story.storyType === 'headerFooterPart')
  );
}

function resolveHeaderFooterTextTarget(currentSelection: unknown): SessionShortcutRouteResult & {
  target?: { kind: 'text'; segments: unknown[]; story?: unknown };
} {
  if (!isPlainObject(currentSelection) || !isTextTarget(currentSelection.target)) {
    return { handled: false, reason: 'page-field-selection-unavailable' };
  }
  if (!isHeaderFooterStory(currentSelection.target.story)) {
    return { handled: false, reason: 'page-field-context-unavailable' };
  }
  return { handled: true, target: currentSelection.target };
}

function runListThenApply(
  list: (() => unknown) | undefined,
  apply: ((input: unknown) => unknown) | undefined,
): boolean {
  if (!isFn(list) || !isFn(apply)) return false;
  void Promise.resolve()
    .then(() => list())
    .then((result) => {
      for (const item of listItems(result)) {
        try {
          void Promise.resolve(apply({ target: targetOf(item) })).catch(() => {});
        } catch {}
      }
    })
    .catch(() => {});
  return true;
}

export function createV2SessionShortcutRoutes(deps: CreateV2SessionShortcutRoutesDeps): SessionShortcutRoutes {
  const documentMode = deps.documentMode;
  const toggleTrackedChanges = documentMode
    ? () => {
        const mode = documentMode.get();
        if (mode !== 'editing' && mode !== 'suggesting') return { handled: false, reason: 'read-only' };
        documentMode.set(mode === 'editing' ? 'suggesting' : 'editing');
        return true;
      }
    : undefined;
  const releaseDocumentFocus = deps.releaseDocumentFocus;
  const exitSession = releaseDocumentFocus
    ? (): RouteReturn => releaseDocumentFocus() || { handled: false, reason: 'focus-outside-document-text' }
    : undefined;

  const focusToolbar = (): RouteReturn => {
    const container = deps.resolveToolbarElement();
    if (!container) return releaseDocumentFocus?.() || { handled: false, reason: 'no-toolbar' };
    const inner =
      typeof container.matches === 'function' && container.matches(TOOLBAR_FOCUS_SELECTOR)
        ? container
        : ((container.querySelector?.(TOOLBAR_FOCUS_SELECTOR) as HTMLElement | null) ?? container);
    if (!inner) return { handled: false, reason: 'no-toolbar' };
    if (!inner.hasAttribute('tabindex')) inner.setAttribute('tabindex', '0');
    if (typeof inner.focus !== 'function') return { handled: false, reason: 'no-toolbar' };
    inner.focus();
    return true;
  };

  const updateFields = (): RouteReturn => {
    const doc = deps.getDocumentApi();
    if (!doc) return { handled: false, reason: 'document-api-unavailable' };
    const apply = (
      memberPath: 'toc.update' | 'fields.rebuild' | 'index.rebuild',
      mutation: ((input: unknown) => unknown) | undefined,
    ) =>
      isFn(mutation)
        ? (input: unknown) =>
            deps.runReferenceMutation ? deps.runReferenceMutation(memberPath, input) : mutation(input)
        : undefined;
    let ran = runListThenApply(doc.toc?.list, apply('toc.update', doc.toc?.update));
    if (deps.refreshFields && isFn(doc.fields?.list) && isFn(doc.fields?.rebuild)) {
      void deps.refreshFields().catch(() => {});
      ran = true;
    } else {
      ran = runListThenApply(doc.fields?.list, apply('fields.rebuild', doc.fields?.rebuild)) || ran;
    }
    ran = runListThenApply(doc.index?.list, apply('index.rebuild', doc.index?.rebuild)) || ran;
    return ran ? true : { handled: false, reason: 'field-update-workflow-unavailable' };
  };

  const insertPageField = (kind: 'page' | 'numpages'): RouteReturn => {
    if (kind === 'page' && deps.pageNumberCommand) {
      if (!deps.pageNumberCommand.isEnabled()) return { handled: false, reason: 'page-field-context-unavailable' };
      void deps.pageNumberCommand.execute().catch(() => {});
      return true;
    }
    const doc = deps.getDocumentApi();
    if (!doc) return { handled: false, reason: 'document-api-unavailable' };
    if (!isFn(doc.fields?.insert)) return { handled: false, reason: 'page-field-insert-unavailable' };
    if (!isFn(doc.selection?.current)) return { handled: false, reason: 'page-field-selection-unavailable' };
    try {
      const isCurrent = kind === 'numpages' ? deps.captureTotalPageCountContext?.() : undefined;
      if (isCurrent === null) return { handled: false, reason: 'page-field-context-unavailable' };
      const selection = doc.selection.current({ includeText: false });
      if (isPromiseLike(selection)) {
        if (!isCurrent) return { handled: false, reason: 'page-field-selection-async' };
        void selection
          .then((info) => {
            if (!isCurrent()) return;
            const { target } = resolveHeaderFooterTextTarget(info);
            if (!target) return;
            const input = { at: target, instruction: 'NUMPAGES', mode: 'raw' };
            return deps.runReferenceMutation
              ? deps.runReferenceMutation('fields.insert', input)
              : doc.fields?.insert?.(input);
          })
          .catch(() => {});
        return true;
      }
      const target = resolveHeaderFooterTextTarget(selection);
      if (!target.handled || !target.target) {
        return { handled: false, reason: target.reason ?? 'page-field-context-unavailable' };
      }
      const instruction = kind === 'page' ? 'PAGE' : 'NUMPAGES';
      const input = { at: target.target, instruction, mode: 'raw' };
      const result =
        kind === 'numpages' && deps.runReferenceMutation
          ? deps.runReferenceMutation('fields.insert', input)
          : doc.fields.insert(input);
      if (isPromiseLike(result)) {
        void result.catch(() => {});
      } else if (isPlainObject(result) && result.success === false) {
        return { handled: false, reason: 'page-field-insert-failed' };
      }
    } catch {
      return { handled: false, reason: 'page-field-insert-failed' };
    }
    return true;
  };

  return {
    focusToolbar,
    updateFields,
    insertPageField,
    ...(exitSession ? { exitSession } : {}),
    ...(toggleTrackedChanges ? { toggleTrackedChanges } : {}),
  };
}
