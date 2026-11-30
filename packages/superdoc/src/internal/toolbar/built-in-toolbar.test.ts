import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import { DOMWrapper } from '@vue/test-utils';
import { BuiltInToolbar } from './built-in-toolbar.js';
import { useToolbarItem } from './built-in/use-toolbar-item.js';
import { createSuperDocUI, registerFirstPartyCommandMutation } from '../../public/ui/create-super-doc-ui.js';
import type { SuperDocLike, SuperDocUI } from '../../public/ui/types.js';
import { normalizeUiConfig } from '../../core/config/normalize-ui-config.js';
import type { ToolbarConfig } from '../../core/types/index.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';
import { ENGLISH_I18N } from '../../core/i18n/create-i18n.js';

/**
 * Controllers created by `makeHost`. The toolbar is a pure consumer of
 * `superdoc.ui` — the host owns the controller, exactly as `SuperDoc` does in
 * production — so the suite, not `toolbar.destroy()`, tears them down.
 */
const hostControllers: SuperDocUI[] = [];

function makeHost(overrides: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<() => void>>();
  const defaultConfig = {
    documentMode: 'editing',
    rulers: false,
    layoutEngineOptions: { showFormattingMarks: false },
  };
  const base = {
    activeEditor: { id: 'editor-1' },
    config: defaultConfig,
    fonts: {
      getDocumentFontOptions: () => [],
    },
    on: (event: string, handler: () => void) => {
      let handlers = listeners.get(event);
      if (!handlers) {
        handlers = new Set();
        listeners.set(event, handlers);
      }
      handlers.add(handler);
    },
    off: (event: string, handler: () => void) => {
      listeners.get(event)?.delete(handler);
    },
    emit: (event: string) => {
      for (const handler of listeners.get(event) ?? []) handler();
    },
    registeredListeners: () =>
      [...listeners].flatMap(([event, handlers]) => [...handlers].map((handler) => ({ event, handler }))),
    toggleRuler: vi.fn(),
    toggleFormattingMarks: vi.fn(),
    setShowFormattingMarks: vi.fn(),
    ...overrides,
  };
  const host: Record<string, unknown> = {
    ...base,
    config: {
      ...defaultConfig,
      ...(overrides.config as Record<string, unknown> | undefined),
    },
  };

  // Mirror `SuperDoc.ui`: one lazily created controller per host, with a
  // stable identity, owned by the host rather than by its consumers.
  let ui: SuperDocUI | null = null;
  Object.defineProperty(host, 'ui', {
    get() {
      if (!ui) {
        ui = createSuperDocUI({ superdoc: host as SuperDocLike });
        hostControllers.push(ui);
      }
      return ui;
    },
  });
  return host;
}

function makeCommandDoc(extra: Record<string, unknown>) {
  const selectionTarget = {
    kind: 'selection',
    start: { kind: 'text', blockId: 'P1', offset: 0 },
    end: { kind: 'text', blockId: 'P1', offset: 3 },
  };
  return {
    comments: { list: () => ({ items: [] }) },
    trackChanges: { list: () => ({ items: [] }) },
    selection: {
      current: () => ({
        empty: false,
        target: { kind: 'text', segments: [{ blockId: 'P1', range: { start: 0, end: 3 } }] },
        selectionTarget,
        activeMarks: [],
        activeCommentIds: [],
        activeChangeIds: [],
        text: 'one',
      }),
    },
    ...extra,
  };
}

function makeFocusableHost(docExtra: Record<string, unknown> = {}) {
  const editorSurface = document.createElement('div');
  editorSurface.setAttribute('role', 'textbox');
  editorSurface.setAttribute('aria-label', 'SuperDoc body (v2)');
  editorSurface.tabIndex = 0;
  document.body.append(editorSurface);

  const focus = vi.fn(() => editorSurface.focus());
  const activeEditor = {
    id: 'editor-1',
    focus,
    ...(Object.keys(docExtra).length > 0 ? { doc: makeCommandDoc(docExtra) } : {}),
  };
  return { editorSurface, focus, host: makeHost({ activeEditor, focus }) };
}

afterEach(() => {
  for (const controller of hostControllers.splice(0)) controller.destroy();
  document.body.innerHTML = '';
});

/** Wait for an element that an opened toolbar menu renders; menus mount asynchronously. */
async function waitForElement<T extends Element>(
  find: () => T | null | undefined,
  describeMissing?: () => string,
): Promise<T> {
  return vi.waitFor(() => {
    const element = find();
    expect(element, element ? undefined : describeMissing?.()).toBeTruthy();
    return element!;
  });
}

async function clickInLaterMillisecond(element: HTMLElement): Promise<void> {
  const renderedBy = Date.now();
  await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(renderedBy), { interval: 1 });
  element.click();
}

describe('BuiltInToolbar', () => {
  describe('custom overflow priority', () => {
    function mountToolbar(width: number, options: ToolbarConfig = {}) {
      const container = document.createElement('div');
      Object.defineProperty(container, 'offsetWidth', { configurable: true, get: () => width });
      document.body.append(container);
      const normalized = normalizeUiConfig({
        ui: { toolbar: { ...options, container, responsiveTo: 'container' } },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        selector: normalized.container,
        ...normalized.options,
      });
      return {
        toolbar,
        container,
        resize: (nextWidth: number) => {
          width = nextWidth;
          toolbar.onToolbarResize();
        },
      };
    }

    const customItems: ToolbarConfig['customItems'] = [
      { type: 'button', id: 'approve', label: 'Approve', overflowPriority: 10, onSelect: () => {} },
      {
        type: 'dropdown',
        id: 'status',
        label: 'Status',
        size: 'wide',
        overflowPriority: 20,
        options: [{ id: 'draft', label: 'Draft' }],
        onSelect: () => {},
      },
    ];

    it('keeps important custom controls on a full toolbar before ordinary controls', () => {
      const { toolbar, container } = mountToolbar(700, { customItems });
      try {
        expect(container.querySelector('[data-item="btn-approve"]')).not.toBeNull();
        expect(container.querySelector('[data-item="btn-status"]')).not.toBeNull();
        expect(toolbar.overflowItems.some((item) => !item.isCustomToolbarItem)).toBe(true);
      } finally {
        toolbar.destroy();
      }
    });

    it('allocates by priority while preserving configured order and dropdown selection across resizes', () => {
      const { toolbar, resize } = mountToolbar(300, { items: {}, customItems });
      try {
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['approve', 'status']);
        const status = toolbar.getToolbarItemByName('status');
        if (!status) throw new Error('Status control missing');
        status.selectedValue.value = 'draft';

        resize(200);
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['overflow', 'status']);
        expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['approve']);
        resize(100);
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['overflow']);
        expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['approve', 'status']);
        resize(300);
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['approve', 'status']);
        expect(toolbar.getToolbarItemByName('status')?.selectedValue.value).toBe('draft');
      } finally {
        toolbar.destroy();
      }
    });

    it('lets a prioritized custom control displace ordinary sticky controls when space is limited', () => {
      const { toolbar } = mountToolbar(200, { customItems });
      try {
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toContain('status');
        expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('documentMode');
      } finally {
        toolbar.destroy();
      }
    });

    it('retains configuration order for equal priorities', () => {
      const { toolbar } = mountToolbar(150, {
        items: {},
        customItems: [
          { type: 'button', id: 'first', label: 'First', overflowPriority: 1, onSelect: () => {} },
          { type: 'button', id: 'second', label: 'Second', overflowPriority: 1, onSelect: () => {} },
        ],
      });
      try {
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['overflow', 'first']);
        expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['second']);
      } finally {
        toolbar.destroy();
      }
    });

    it('uses remaining space for a smaller control when the highest priority cannot fit', () => {
      const { toolbar } = mountToolbar(150, { items: {}, customItems });
      try {
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['overflow', 'approve']);
        expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['status']);
      } finally {
        toolbar.destroy();
      }
    });

    it('preserves default menu allocation when all custom priorities are zero', () => {
      const implicit = mountToolbar(700, {
        customItems: [{ type: 'button', id: 'action', label: 'Action', onSelect: () => {} }],
      }).toolbar;
      const explicit = mountToolbar(700, {
        customItems: [{ type: 'button', id: 'action', label: 'Action', overflowPriority: 0, onSelect: () => {} }],
      }).toolbar;
      try {
        expect(explicit.toolbarItems.map((item) => item.name.value)).toEqual(
          implicit.toolbarItems.map((item) => item.name.value),
        );
        expect(explicit.overflowItems.map((item) => item.name.value)).toEqual(
          implicit.overflowItems.map((item) => item.name.value),
        );
      } finally {
        implicit.destroy();
        explicit.destroy();
      }
    });

    it('allows lower priorities and ignores non-finite priorities', () => {
      const { toolbar } = mountToolbar(150, {
        items: {},
        customItems: [
          { type: 'button', id: 'lower', label: 'Lower', overflowPriority: -1, onSelect: () => {} },
          { type: 'button', id: 'normal', label: 'Normal', overflowPriority: NaN, onSelect: () => {} },
          { type: 'button', id: 'invalid', label: 'Invalid', overflowPriority: Infinity, onSelect: () => {} },
        ],
      });
      try {
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['overflow', 'normal']);
        expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['lower', 'invalid']);
      } finally {
        toolbar.destroy();
      }
    });

    it('keeps global visible policy independent of per-item priority', () => {
      const { toolbar } = mountToolbar(100, { items: {}, customItems, overflow: 'visible' });
      try {
        expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['approve', 'status']);
        expect(toolbar.overflowItems).toEqual([]);
      } finally {
        toolbar.destroy();
      }
    });
  });

  it('keeps the default toolbar out of the document-wide comments directory', async () => {
    const list = vi.fn(() => ({ items: [] }));
    const host = makeHost({
      activeEditor: {
        id: 'editor-1',
        editorVersion: 2,
        doc: makeCommandDoc({ comments: { list } }),
        reviewWindow: {
          getSnapshot: () => ({ status: 'ready', commentItems: [], trackedChangeItems: [] }),
          subscribe: () => () => {},
        },
        host: {
          getDocumentLoadingSnapshot: () => ({ sourceStage: 'source-complete' }),
          subscribeDocumentLoading: () => () => {},
          getForegroundMutationState: () => ({ active: 0, pending: 0 }),
        },
      },
    });
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    try {
      await nextTick();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(list).not.toHaveBeenCalled();
    } finally {
      toolbar.destroy();
    }
  });

  it('updates comments layout from host events and releases the listener on destroy', () => {
    let layout = { requested: 'sidebar', effective: 'sidebar' };
    const host = makeHost({ getCommentsLayout: () => layout, uiConfig: { comments: { enabled: true } } });
    const emit = host.emit;
    const registeredListeners = host.registeredListeners;
    if (typeof emit !== 'function' || typeof registeredListeners !== 'function') {
      throw new Error('Host events are unavailable');
    }
    expect(host.ui).toBeTruthy();
    const listenersBeforeToolbar = new Set(registeredListeners().map(({ handler }) => handler));
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      showCommentsLayoutButton: true,
    });
    const item = toolbar.getToolbarItemByName('commentsLayout');
    if (!item) throw new Error('Comments layout control is unavailable');
    try {
      expect(item.selectedValue.value).toBe('sidebar');
      layout = { requested: 'inline', effective: 'inline' };
      emit('comments-layout-change');
      expect(item.selectedValue.value).toBe('inline');
      layout = { requested: 'auto', effective: 'sidebar' };
      emit('comments-layout-change');
      expect(item.label.value).toBe('Auto (Sidebar)');
      layout = { requested: 'auto', effective: 'inline' };
      emit('comments-layout-change');
      expect(item.label.value).toBe('Auto (Inline)');
    } finally {
      toolbar.destroy();
    }
    const listenersLeftByToolbar = registeredListeners()
      .filter(({ handler }) => !listenersBeforeToolbar.has(handler))
      .map(({ event }) => event);
    expect(listenersLeftByToolbar).toEqual([]);
  });

  it('assigns a distinct render identity to every default toolbar slot', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      hideButtons: false,
    });
    try {
      const names = toolbar.toolbarItems.map((item) => item.name.value);
      expect(names.filter((name) => name === 'separator').length).toBeGreaterThan(1);
      for (const items of [toolbar.toolbarItems, toolbar.overflowItems]) {
        const ids = items.map((item) => item.id.value);
        expect(new Set(ids).size).toBe(ids.length);
      }
      toolbar.onToolbarResize();
      expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(names);
      const rebuiltIds = toolbar.toolbarItems.map((item) => item.id.value);
      expect(new Set(rebuiltIds).size).toBe(rebuiltIds.length);
    } finally {
      toolbar.destroy();
    }
  });

  it('adds document fonts to the open font list without rebuilding the toolbar', () => {
    let options = [{ label: 'Arial', value: 'Arial', previewFamily: 'Arial' }];
    const host = makeHost({ fonts: { getDocumentFontOptions: () => [], getFontFamilyOptions: () => options } });
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const rebuilt = vi.fn();
    toolbar.on('toolbar-items-changed', rebuilt);
    try {
      const fontFamily = toolbar.getToolbarItemByName('fontFamily')!;
      const alignment = toolbar.getToolbarItemByName('textAlign')!;
      alignment.expand.value = true;
      options = [...options, { label: 'Calibri Light', value: 'Calibri Light', previewFamily: 'Carlito' }];
      (host.emit as (event: string) => void)('fonts-changed');
      expect(rebuilt).not.toHaveBeenCalled();
      expect(toolbar.getToolbarItemByName('fontFamily')).toBe(fontFamily);
      expect(toolbar.getToolbarItemByName('textAlign')).toBe(alignment);
      expect(alignment.expand.value).toBe(true);
      expect(fontFamily.nestedOptions.value.map((option) => option.label)).toEqual(['Arial', 'Calibri Light']);
      fontFamily.activate({ fontFamily: 'Calibri Light' });
      expect(fontFamily.label.value).toBe('Calibri Light');
      expect(fontFamily.selectedValue.value).toBe('Calibri Light');
    } finally {
      toolbar.destroy();
    }
  });

  it('leaves Watermark out of the default toolbar and includes it when requested', () => {
    const host = makeHost();
    const defaultToolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    expect(defaultToolbar.getToolbarItemByName('watermark')).toBeUndefined();
    const normalized = normalizeUiConfig({ ui: { toolbar: { includeItems: ['watermark'] } } }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      ...normalized.options,
    });
    expect(toolbar.getToolbarItemByName('watermark')).toBeTruthy();
    defaultToolbar.destroy();
    toolbar.destroy();
  });

  it('labels the document-mode button from a string text override and ignores a non-string one', () => {
    const labelFor = (documentEditingMode: unknown) => {
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        texts: { documentEditingMode },
      });
      const label = toolbar.getToolbarItemByName('documentMode')?.label.value;
      toolbar.destroy();
      return label;
    };

    expect(labelFor('Edit mode')).toBe('Edit mode');
    expect(labelFor(5)).toBe('Editing');
  });

  it.each(['editing', 'suggesting', 'viewing'])(
    'opens the existing watermark workflow from the %s toolbar',
    async (documentMode) => {
      const host = makeHost({ config: { documentMode } });
      const open = vi.spyOn(host.ui.watermark, 'open').mockReturnValue({ ok: true });
      const toolbarContainer = document.createElement('div');
      document.body.append(toolbarContainer);
      const normalized = normalizeUiConfig({
        ui: { toolbar: { items: { center: ['watermark'] }, overflow: 'visible' } },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        selector: toolbarContainer,
        ...normalized.options,
      });
      await nextTick();
      const item = toolbar.getToolbarItemByName('watermark');
      expect(item?.disabled.value).toBe(false);
      const button = toolbarContainer.querySelector<HTMLElement>('[aria-label="Watermark"]');
      expect(button).not.toBeNull();
      button!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(open).toHaveBeenCalledOnce();
      expect(item.tooltip.value).toBe('Watermark');
      toolbar.destroy();
    },
  );

  it('disables Watermark before a document is ready', () => {
    const host = makeHost({ activeEditor: null });
    const normalized = normalizeUiConfig({ ui: { toolbar: { includeItems: ['watermark'] } } }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      ...normalized.options,
    });
    expect(toolbar.getToolbarItemByName('watermark')?.disabled.value).toBe(true);
    toolbar.destroy();
  });

  it.each([true, false])(
    'enables the overflow trigger only when its Watermark child is available (ready=%s)',
    (ready) => {
      const host = makeHost({ activeEditor: ready ? { id: 'editor-1' } : null, config: { documentMode: 'viewing' } });
      const toolbarContainer = document.createElement('div');
      Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 50 });
      document.body.append(toolbarContainer);
      const normalized = normalizeUiConfig({
        ui: { toolbar: { items: { center: ['watermark'] }, responsiveTo: 'container' } },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        selector: toolbarContainer,
        ...normalized.options,
      });

      toolbar.snapshot = { commands: { 'document-mode': { value: 'viewing' } } };
      toolbar.updateToolbarState();

      expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['watermark']);
      expect(toolbar.getToolbarItemByName('watermark')?.disabled.value).toBe(!ready);
      expect(toolbar.getToolbarItemByName('overflow')?.disabled.value).toBe(!ready);
      toolbar.destroy();
    },
  );

  it('moves Watermark into ordinary overflow and honors explicit exclusion', () => {
    const host = makeHost();
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 50 });
    document.body.append(toolbarContainer);
    const normalized = normalizeUiConfig({
      ui: { toolbar: { items: { center: ['watermark'] }, responsiveTo: 'container' } },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      selector: toolbarContainer,
      ...normalized.options,
    });
    expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('watermark');
    toolbar.destroy();
    const excluded = normalizeUiConfig({
      ui: { toolbar: { includeItems: ['watermark'], excludeItems: ['watermark'] } },
    }).toolbar;
    const excludedToolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      ...excluded.options,
    });
    expect(excludedToolbar.getToolbarItemByName('watermark')).toBeUndefined();
    excludedToolbar.destroy();
  });

  describe('Page number', () => {
    const FOOTER = { kind: 'story', storyType: 'headerFooterPart', refId: 'rId7' };
    const ADDED = {
      success: true,
      section: { kind: 'section', sectionId: 'section-0' },
      kind: 'footer',
      parts: [{ kind: 'headerFooterPart', refId: 'rId7' }],
      titlePage: false,
    };
    const FOOTER_NUMBERS = {
      section: { kind: 'section', sectionId: 'section-0' },
      placements: [{ kind: 'footer', alignment: 'center', parts: [{ kind: 'headerFooterPart', refId: 'rId7' }] }],
      showOnFirstPage: true,
      titlePage: false,
      format: 'decimal',
      start: null,
    };
    const itemNames = (toolbar: BuiltInToolbar) =>
      [...toolbar.toolbarItems, ...toolbar.overflowItems].map((item) => item.name.value);

    function makePageNumberHost(
      story: Record<string, unknown> | null,
      documentMode = 'editing',
      current: Record<string, unknown> | null = null,
    ) {
      const insertAtSelection = vi.fn(async (..._args: unknown[]) => ({
        success: true,
        field: { kind: 'field', blockId: 'F1' },
      }));
      const codeInsertAtSelection = vi.fn(async (..._args: unknown[]) => ({
        success: true,
        field: { kind: 'field', blockId: 'F1' },
      }));
      const addPageNumbers = vi.fn(async (..._args: unknown[]): Promise<unknown> => ADDED);
      const codeAddPageNumbers = vi.fn(async (..._args: unknown[]): Promise<unknown> => ADDED);
      const removePageNumbers = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ success: true, parts: [] }));
      const readPageNumbers = vi.fn(async () => current);
      const v2Host = {
        getHandles: () => ({
          editing: {
            fields: { insertAtSelection },
            pageNumbers: { set: addPageNumbers, remove: removePageNumbers, get: vi.fn() },
          },
        }),
        getCodeFieldEditingCommands: () => ({ insertAtSelection: codeInsertAtSelection }),
        getCodePageNumberEditingCommands: () => ({ set: codeAddPageNumbers, remove: vi.fn(), get: readPageNumbers }),
      };
      const withStory = story ? { story } : {};
      const doc = {
        comments: { list: () => ({ items: [] }) },
        trackChanges: { list: () => ({ items: [] }) },
        fields: { insert: vi.fn() },
        headerFooters: { pageNumbers: { set: vi.fn(), remove: vi.fn(), get: vi.fn() } },
        selection: {
          current: () => ({
            empty: true,
            target: { kind: 'text', segments: [{ blockId: 'F1', range: { start: 0, end: 0 } }], ...withStory },
            selectionTarget: null,
            activeMarks: [],
            activeCommentIds: [],
            activeChangeIds: [],
            text: '',
          }),
        },
      };
      const host = makeHost({
        activeEditor: { id: 'editor-1', editorVersion: 2, host: v2Host, doc },
        config: { documentMode },
      });
      registerFirstPartyCommandMutation(host, v2Host, {
        supports: () => false,
        run: vi.fn(),
        runListApply: async () => false,
      });
      return {
        host,
        insertAtSelection,
        codeInsertAtSelection,
        addPageNumbers,
        codeAddPageNumbers,
        removePageNumbers,
        readPageNumbers,
      };
    }

    async function openPageNumberMenu(host: ReturnType<typeof makeHost>) {
      const toolbarContainer = document.createElement('div');
      document.body.append(toolbarContainer);
      const normalized = normalizeUiConfig({
        ui: { toolbar: { items: { center: ['page-number'] }, includeItems: ['page-number'], overflow: 'visible' } },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        selector: toolbarContainer,
        ...normalized.options,
      });
      const item = toolbar.getToolbarItemByName('pageNumber')!;
      await vi.waitFor(() => expect(item.disabled.value).toBe(false));
      await nextTick();
      toolbarContainer.querySelector<HTMLElement>('[aria-label="Page number"]')!.click();
      const menu = await waitForElement(() => document.querySelector<HTMLElement>('[data-sd-page-number-menu]'));
      return { toolbar, item, menu };
    }

    const addButton = (menu: HTMLElement) => menu.querySelector<HTMLButtonElement>('[data-sd-page-number-add]')!;
    const atCursorButton = (menu: HTMLElement) =>
      menu.querySelector<HTMLButtonElement>('[data-sd-page-number-at-cursor]')!;

    it('stays out of the default toolbar and its overflow', () => {
      const host = makeHost();
      const toolbarContainer = document.createElement('div');
      Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 50 });
      document.body.append(toolbarContainer);
      const normalized = normalizeUiConfig({ ui: { toolbar: { responsiveTo: 'container' } } }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        selector: toolbarContainer,
        ...normalized.options,
      });
      expect(itemNames(toolbar)).not.toContain('pageNumber');
      toolbar.destroy();
    });

    it('adds exactly one control through includeItems without changing the default items', () => {
      const host = makeHost();
      const defaultToolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
      });
      const normalized = normalizeUiConfig({ ui: { toolbar: { includeItems: ['page-number'] } } }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        ...normalized.options,
      });
      const names = itemNames(toolbar);
      expect(names.filter((name) => name === 'pageNumber')).toHaveLength(1);
      expect(names.filter((name) => name !== 'pageNumber')).toEqual(itemNames(defaultToolbar));
      defaultToolbar.destroy();
      toolbar.destroy();
    });

    it('renders at the explicit items placement with its label and tooltip', async () => {
      const toolbarContainer = document.createElement('div');
      document.body.append(toolbarContainer);
      const normalized = normalizeUiConfig({
        ui: {
          toolbar: { items: { center: ['bold', 'page-number'] }, includeItems: ['page-number'], overflow: 'visible' },
        },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        selector: toolbarContainer,
        ...normalized.options,
      });
      await nextTick();
      expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(['bold', 'pageNumber']);
      expect(toolbarContainer.querySelector('[aria-label="Page number"]')).not.toBeNull();
      expect(toolbar.getToolbarItemByName('pageNumber')?.tooltip.value).toBe('Page number');
      toolbar.destroy();
    });

    it('moves into ordinary overflow at narrow widths and honors explicit exclusion', () => {
      const host = makeHost();
      const toolbarContainer = document.createElement('div');
      Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 50 });
      document.body.append(toolbarContainer);
      const normalized = normalizeUiConfig({
        ui: { toolbar: { includeItems: ['page-number'], responsiveTo: 'container' } },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        selector: toolbarContainer,
        ...normalized.options,
      });
      expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('pageNumber');
      toolbar.destroy();
      const excluded = normalizeUiConfig({
        ui: { toolbar: { includeItems: ['page-number'], excludeItems: ['page-number'] } },
      }).toolbar;
      const excludedToolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        ...excluded.options,
      });
      expect(excludedToolbar.getToolbarItemByName('pageNumber')).toBeUndefined();
      excludedToolbar.destroy();
    });

    it('opens from the body with numbering available and insert at cursor unavailable', async () => {
      const { host, insertAtSelection } = makePageNumberHost(null);
      const { toolbar, menu } = await openPageNumberMenu(host);

      expect(addButton(menu).disabled).toBe(false);
      expect(atCursorButton(menu).disabled).toBe(true);
      expect(menu.textContent).toContain('Click into a header or footer first');
      atCursorButton(menu).click();
      expect(insertAtSelection).not.toHaveBeenCalled();
      toolbar.destroy();
    });

    it('adds page numbers at the chosen position through the human-attributed command', async () => {
      const { host, addPageNumbers, codeAddPageNumbers } = makePageNumberHost(null);
      const { toolbar, item, menu } = await openPageNumberMenu(host);

      menu.querySelector<HTMLElement>('[data-position="top"][data-alignment="center"]')!.click();
      menu.querySelector<HTMLInputElement>('[data-sd-page-number-first-page]')!.click();
      addButton(menu).click();

      await vi.waitFor(() =>
        expect(addPageNumbers).toHaveBeenCalledWith({ kind: 'header', alignment: 'center', showOnFirstPage: false }),
      );
      expect(codeAddPageNumbers).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(item.expand.value).toBe(false));
      toolbar.destroy();
    });

    it('shows the section numbers and moves them, keeping the popover open when the move is refused', async () => {
      const { host, addPageNumbers, readPageNumbers } = makePageNumberHost(null, 'editing', FOOTER_NUMBERS);
      addPageNumbers.mockResolvedValueOnce({
        success: false,
        failure: {
          code: 'PRECONDITION_FAILED',
          message: 'shares its line',
          details: { reason: 'page-number-has-content', kind: 'footer' },
        },
      });
      const { toolbar, item, menu } = await openPageNumberMenu(host);

      await vi.waitFor(() => expect(addButton(menu).textContent?.trim()).toBe('Apply'));
      expect(readPageNumbers).toHaveBeenCalled();
      expect(menu.querySelector('[aria-checked="true"]')?.getAttribute('aria-label')).toBe('Bottom of page, center');
      menu.querySelector<HTMLElement>('[data-position="top"][data-alignment="center"]')!.click();
      addButton(menu).click();

      await vi.waitFor(() => expect(addPageNumbers).toHaveBeenCalledWith({ kind: 'header', alignment: 'center' }));
      await vi.waitFor(() => expect(menu.textContent).toContain('Edit the footer directly to change it.'));
      expect(item.expand.value).toBe(true);
      toolbar.destroy();
    });

    it('removes the section numbers from the popover', async () => {
      const { host, removePageNumbers } = makePageNumberHost(null, 'editing', FOOTER_NUMBERS);
      const { toolbar, item, menu } = await openPageNumberMenu(host);

      await vi.waitFor(() => expect(menu.querySelector('[data-sd-page-number-remove]')).not.toBeNull());
      menu.querySelector<HTMLButtonElement>('[data-sd-page-number-remove]')!.click();

      await vi.waitFor(() => expect(removePageNumbers).toHaveBeenCalledWith({}));
      await vi.waitFor(() => expect(item.expand.value).toBe(false));
      toolbar.destroy();
    });

    it('inserts at the footer cursor from the popover', async () => {
      const { host, insertAtSelection, addPageNumbers } = makePageNumberHost(FOOTER);
      const { toolbar, item, menu } = await openPageNumberMenu(host);

      expect(atCursorButton(menu).disabled).toBe(false);
      atCursorButton(menu).click();

      await vi.waitFor(() => expect(insertAtSelection).toHaveBeenCalledWith({ instruction: 'PAGE' }));
      expect(addPageNumbers).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(item.expand.value).toBe(false));
      toolbar.destroy();
    });

    it('offers a tracked insert at the cursor but not numbering while suggesting', async () => {
      const { host, insertAtSelection, addPageNumbers } = makePageNumberHost(FOOTER, 'suggesting');
      const { toolbar, menu } = await openPageNumberMenu(host);

      expect(addButton(menu).disabled).toBe(true);
      expect(menu.textContent).toContain('Switch to Editing');
      addButton(menu).click();
      atCursorButton(menu).click();

      await vi.waitFor(() =>
        expect(insertAtSelection).toHaveBeenCalledWith({ instruction: 'PAGE' }, { changeMode: 'tracked' }),
      );
      expect(addPageNumbers).not.toHaveBeenCalled();
      toolbar.destroy();
    });

    it('lets custom items run both commands as application code', async () => {
      const { host, insertAtSelection, codeInsertAtSelection, addPageNumbers, codeAddPageNumbers } =
        makePageNumberHost(FOOTER);
      const normalized = normalizeUiConfig({
        ui: {
          toolbar: {
            customItems: [
              { type: 'button', id: 'app-page-number', label: 'Page #', command: 'page-number-insert' },
              { type: 'button', id: 'app-page-numbers', label: 'Number pages', command: 'page-numbers-apply' },
            ],
          },
        },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        ...normalized.options,
      });
      const atCursor = toolbar.getToolbarItemByName('app-page-number');
      const numberPages = toolbar.getToolbarItemByName('app-page-numbers');
      await vi.waitFor(() => expect(atCursor?.disabled.value).toBe(false));
      await vi.waitFor(() => expect(numberPages?.disabled.value).toBe(false));

      toolbar.emitCommand({ item: atCursor });
      toolbar.emitCommand({ item: numberPages });

      await vi.waitFor(() => expect(codeInsertAtSelection).toHaveBeenCalledWith({ instruction: 'PAGE' }));
      await vi.waitFor(() => expect(codeAddPageNumbers).toHaveBeenCalledWith({ kind: 'footer' }));
      expect(insertAtSelection).not.toHaveBeenCalled();
      expect(addPageNumbers).not.toHaveBeenCalled();
      toolbar.destroy();
    });
  });

  it('drops orphaned separators, per rendered group, when excludeItems removes a whole control group', () => {
    const host = makeHost();
    const normalized = normalizeUiConfig({
      ui: { toolbar: { excludeItems: ['fontFamily', 'fontSize', 'bold', 'italic', 'underline'] } },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      ...normalized.options,
    });

    for (const group of ['left', 'center', 'right'] as const) {
      const types = toolbar.getToolbarItemByGroup(group).map((item) => item.type);
      expect(types[0]).not.toBe('separator');
      expect(types[types.length - 1]).not.toBe('separator');
      for (let i = 0; i < types.length - 1; i += 1) {
        expect(types[i] === 'separator' && types[i + 1] === 'separator').toBe(false);
      }
    }

    toolbar.destroy();
  });

  it('treats a groups array as group ordering instead of button composition', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: ['left', 'center', 'right'],
      hideButtons: false,
    });

    expect(toolbar.getToolbarItemByName('bold')).toBeTruthy();
    expect(toolbar.config.toolbarGroups).toEqual(['left', 'center', 'right']);
    await nextTick();
    expect(toolbarContainer.querySelector('[data-item="btn-bold"]')).not.toBeNull();
    expect(toolbarContainer.querySelector('[data-item="btn-search"]')).not.toBeNull();
    toolbar.destroy();
  });

  it('disables Search until the built-in search surface is enabled', () => {
    const disabledToolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost({ uiConfig: { search: { enabled: false } } }),
    });
    const enabledToolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost({ uiConfig: { search: { enabled: true } } }),
    });

    expect(disabledToolbar.getToolbarItemByName('search')?.disabled.value).toBe(true);
    expect(enabledToolbar.getToolbarItemByName('search')?.disabled.value).toBe(false);

    disabledToolbar.destroy();
    enabledToolbar.destroy();
  });

  it('keeps custom buttons in their configured group even when groups are explicit', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      groups: {
        left: ['undo', 'redo'],
        center: ['bold'],
        right: ['zoom'],
      },
      customButtons: [
        {
          type: 'button',
          name: 'clear',
          tooltip: 'Clear formatting',
          icon: '<svg />',
          group: 'center',
          command: 'clear-formatting',
        },
      ],
      hideButtons: false,
    });

    expect(toolbar.getToolbarItemByGroup('center').map((item) => item.name.value)).toContain('clear');
    toolbar.destroy();
  });

  it('renders composed items in the configured order within a region', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      groups: { center: ['zoom', 'search', 'ruler', 'documentMode'] },
      hideButtons: false,
    });

    expect(toolbar.getToolbarItemByGroup('center').map((item) => item.name.value)).toEqual([
      'zoom',
      'search',
      'ruler',
      'documentMode',
    ]);
    toolbar.destroy();
  });

  it('renders and runs canonical custom items through the public callback context', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const host = makeHost();
    const onSelect = vi.fn();
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          container: toolbarContainer,
          items: { center: ['bold', 'table-of-contents'] },
          includeItems: ['formatting-marks'],
          overflow: 'visible',
          customItems: [{ type: 'button', id: 'save', label: 'Save', region: 'right', onSelect }],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      selector: normalized.container,
      ...normalized.options,
    });

    await nextTick();
    expect(toolbarContainer.querySelector('[data-item="btn-tableOfContents"]')).not.toBeNull();
    expect(toolbarContainer.querySelector('[data-item="btn-formattingMarks"]')).not.toBeNull();
    const save = toolbarContainer.querySelector<HTMLElement>('[data-item="btn-save"]');
    expect(save?.textContent).toContain('Save');

    save?.click();
    expect(onSelect).toHaveBeenCalledOnce();
    const context = onSelect.mock.calls[0][0] as Record<string, unknown>;
    expect(context.superdoc).toBe(host);
    expect(context.documentMode).toBe('editing');
    expect(context).not.toHaveProperty('item');
    expect(context).not.toHaveProperty('argument');
    expect(context).not.toHaveProperty('payload');
    toolbar.destroy();
  });

  it('moves canonical custom items into the overflow menu', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 50 });
    document.body.append(toolbarContainer);
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          container: toolbarContainer,
          items: {},
          responsiveTo: 'container',
          customItems: [{ type: 'button', id: 'save', label: 'Save', onSelect: () => {} }],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: normalized.container,
      ...normalized.options,
    });

    expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('save');
    expect(toolbarContainer.querySelector('[aria-label="Overflow items"]')).not.toBeNull();
    toolbar.destroy();
  });

  it('uses a canonical custom item size when deciding whether it fits', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 120 });
    document.body.append(toolbarContainer);
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          container: toolbarContainer,
          items: {},
          responsiveTo: 'container',
          customItems: [
            { type: 'button', id: 'review-workflow', label: 'Review workflow', size: 'wide', onSelect: () => {} },
          ],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: normalized.container,
      ...normalized.options,
    });

    expect(toolbar.toolbarItems.map((item) => item.name.value)).not.toContain('review-workflow');
    expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('review-workflow');
    toolbar.destroy();
  });

  it('uses the rendered separator width when deciding whether custom items fit', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 1045 });
    document.body.append(toolbarContainer);
    const wideItems = Array.from({ length: 8 }, (_, index) => ({
      type: 'button' as const,
      id: `action-${index}`,
      label: `Action ${index}`,
      size: 'wide' as const,
      onSelect: () => {},
    }));
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          container: toolbarContainer,
          items: {},
          responsiveTo: 'container',
          customItems: [
            ...wideItems,
            { type: 'separator', id: 'workflow-divider' },
            { type: 'button', id: 'save', label: 'Save', size: 'compact', onSelect: () => {} },
          ],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: normalized.container,
      ...normalized.options,
    });

    expect(toolbar.toolbarItems.map((item) => item.name.value)).toHaveLength(10);
    expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(
      expect.arrayContaining(['workflow-divider', 'save']),
    );
    expect(toolbar.overflowItems).toEqual([]);
    toolbar.destroy();
  });

  it.each([false, true])(
    'shows custom option descriptions and preserves selection (overflow: %s)',
    async (overflow) => {
      const container = document.createElement('div');
      Object.defineProperty(container, 'offsetWidth', { value: overflow ? 50 : 1000 });
      document.body.append(container);
      const onSelect = vi.fn();
      const normalized = normalizeUiConfig({
        ui: {
          toolbar: {
            items: {},
            responsiveTo: 'container',
            customItems: [
              {
                type: 'dropdown',
                id: 'layout-probe',
                label: 'Layout probe',
                options: [
                  {
                    id: 'sidebar',
                    label: 'Sidebar',
                    value: 2,
                    description: 'Keep <b>comments</b> beside the document.',
                  },
                  { id: 'automatic', label: 'Automatic' },
                  {
                    id: 'unavailable',
                    label: 'Unavailable',
                    description: 'Unavailable for this document.',
                    disabled: true,
                  },
                ],
                onSelect,
              },
            ],
          },
        },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        selector: container,
        ...normalized.options,
      });
      try {
        await nextTick();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (overflow) {
          const overflowButton = await waitForElement(() =>
            container.querySelector<HTMLElement>('[aria-label="Overflow items"]'),
          );
          await clickInLaterMillisecond(overflowButton);
          await nextTick();
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
        const trigger = await waitForElement(() =>
          document.querySelector<HTMLElement>('[data-item="btn-layout-probe"]'),
        );
        await clickInLaterMillisecond(trigger);
        const described = await waitForElement(() =>
          document.querySelector<HTMLElement>('[aria-label="Layout probe - Sidebar"]'),
        );
        const description = described.querySelector('.toolbar-dropdown-option__description');
        expect(description?.textContent).toBe('Keep <b>comments</b> beside the document.');
        expect(description?.querySelector('b')).toBeNull();
        expect(described.getAttribute('aria-describedby')).toBe(description?.id);
        expect(
          document
            .querySelector('[aria-label="Layout probe - Automatic"]')
            ?.querySelector('.toolbar-dropdown-option__description'),
        ).toBeNull();
        document.querySelector<HTMLElement>('[aria-label="Layout probe - Unavailable"]')!.click();
        expect(onSelect).not.toHaveBeenCalled();
        described.click();
        expect(onSelect).toHaveBeenCalledWith(
          expect.objectContaining({
            value: 2,
            option: expect.objectContaining({
              id: 'sidebar',
              description: 'Keep <b>comments</b> beside the document.',
            }),
          }),
        );
      } finally {
        toolbar.destroy();
      }
    },
  );

  it('renders canonical dropdown option SVG markup', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          container: toolbarContainer,
          overflow: 'visible',
          customItems: [
            {
              type: 'dropdown',
              id: 'status',
              label: 'Status',
              options: [{ id: 'draft', label: 'Draft', icon: '<svg data-status-icon="draft"></svg>' }],
              onSelect: () => {},
            },
          ],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: normalized.container,
      ...normalized.options,
    });

    toolbarContainer.querySelector<HTMLElement>('[data-item="btn-status"]')?.click();
    await nextTick();
    expect(document.querySelector('svg[data-status-icon="draft"]')).not.toBeNull();
    expect(document.querySelector('.toolbar-dropdown-option__icon')?.textContent).not.toContain('<svg');
    expect(document.querySelector('.toolbar-dropdown-option')?.getAttribute('aria-label')).toBe('Status - Draft');
    toolbar.destroy();
  });

  it('restores the captured selection before an overflow dropdown action runs', async () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 50 });
    document.body.append(toolbarContainer);
    const calls: string[] = [];
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          container: toolbarContainer,
          items: {},
          responsiveTo: 'container',
          customItems: [
            {
              type: 'dropdown',
              id: 'status',
              label: 'Status',
              options: [{ id: 'draft', label: 'Draft' }],
              onSelect: () => calls.push('select'),
            },
          ],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: normalized.container,
      ...normalized.options,
    });
    const describeMissing = (stage: string) => () =>
      JSON.stringify({
        stage,
        availableWidth: toolbar.getAvailableWidth(),
        items: [...toolbar.toolbarItems, ...toolbar.overflowItems].map((item) => ({
          name: item.name.value,
          expanded: item.expand.value,
          disabled: item.disabled.value,
        })),
        toolbar: toolbarContainer.outerHTML,
        menus: [...document.querySelectorAll('[data-sd-part="dropdown-menu"]')].map((menu) => menu.outerHTML),
      });

    try {
      toolbar.pendingSelectionCapture = { target: { kind: 'document' } };
      vi.spyOn(toolbar.ui.selection, 'restore').mockImplementation(() => {
        calls.push('restore');
        return { ok: true, success: true };
      });

      const overflow = await waitForElement(
        () => toolbarContainer.querySelector<HTMLElement>('[aria-label="Overflow items"]'),
        describeMissing('overflow trigger'),
      );
      overflow.click();
      const status = await waitForElement(
        () => document.querySelector<HTMLElement>('[data-item="btn-status"]'),
        describeMissing('nested Status trigger'),
      );
      status.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      status.click();
      const option = await waitForElement(
        () =>
          [...document.querySelectorAll<HTMLElement>('.toolbar-dropdown-option')].find((candidate) =>
            candidate.textContent?.includes('Draft'),
          ),
        describeMissing('Draft option'),
      );
      expect(toolbarContainer.contains(option)).toBe(false);

      option.click();

      await vi.waitFor(() => expect(calls).toEqual(['restore', 'select']));
    } finally {
      toolbar.destroy();
    }
  });

  it('keeps a custom dropdown selection when responsive layout rebuilds the toolbar', () => {
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          customItems: [
            {
              type: 'dropdown',
              id: 'status',
              label: 'Status',
              selectedValue: 'draft',
              options: [
                { id: 'draft', label: 'Draft' },
                { id: 'approved', label: 'Approved' },
              ],
              onSelect: () => {},
            },
          ],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      ...normalized.options,
    });
    const status = toolbar.getToolbarItemByName('status');

    status.selectedValue.value = 'approved';
    toolbar.onToolbarResize();

    expect(toolbar.getToolbarItemByName('status')?.selectedValue.value).toBe('approved');
    toolbar.destroy();
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('save failed'))],
    [
      'throws synchronously',
      () => {
        throw new Error('save failed');
      },
    ],
  ])('reports when a canonical onSelect callback %s', async (_case, onSelect) => {
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          customItems: [{ type: 'button', id: 'save', label: 'Save', onSelect }],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      ...normalized.options,
    });
    const exceptions: Array<{ error: Error; itemName: string | null }> = [];
    toolbar.on('exception', (payload) => exceptions.push(payload));

    toolbar.emitCommand({ item: toolbar.getToolbarItemByName('save') });
    await Promise.resolve();
    await Promise.resolve();

    expect(exceptions).toHaveLength(1);
    expect(exceptions[0].itemName).toBe('save');
    expect(exceptions[0].error.message).toBe('save failed');
    toolbar.destroy();
  });

  it('reports a rejected callback when command registration is unavailable', async () => {
    const host = makeHost();
    const ui = (host as { ui: SuperDocUI }).ui;
    Object.defineProperty(ui.commands, 'register', { configurable: true, value: undefined });
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          customItems: [
            {
              type: 'button',
              id: 'save',
              label: 'Save',
              onSelect: () => Promise.reject(new Error('save failed')),
            },
          ],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      ...normalized.options,
    });
    const exceptions: Array<{ error: Error; itemName: string | null }> = [];
    toolbar.on('exception', (payload) => exceptions.push(payload));

    toolbar.emitCommand({ item: toolbar.getToolbarItemByName('save') });
    await Promise.resolve();
    await Promise.resolve();

    expect(exceptions).toHaveLength(1);
    expect(exceptions[0].itemName).toBe('save');
    expect(exceptions[0].error.message).toBe('save failed');
    toolbar.destroy();
  });

  it('reports when a direct custom-item command cannot run', async () => {
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          customItems: [{ type: 'button', id: 'insert-table', label: 'Insert table', command: 'table-insert' }],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      ...normalized.options,
    });
    const exceptions: Array<{ error: Error; itemName: string | null }> = [];
    toolbar.on('exception', (payload) => exceptions.push(payload));

    toolbar.emitCommand({ item: toolbar.getToolbarItemByName('insert-table') });
    await Promise.resolve();
    await Promise.resolve();

    expect(exceptions).toHaveLength(1);
    expect(exceptions[0].itemName).toBe('insert-table');
    expect(exceptions[0].error.message).toBe(
      '[superdoc toolbar] Command "table-insert" did not run. Check that it is enabled and has the required input.',
    );
    toolbar.destroy();
  });

  it('reflects direct custom-item command state', () => {
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          customItems: [{ type: 'button', id: 'emphasis', label: 'Emphasis', command: 'bold' }],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      ...normalized.options,
    });
    const item = toolbar.getToolbarItemByName('emphasis');

    toolbar.snapshot = {
      commands: { bold: { enabled: false, disabled: true, active: false, supported: true } },
    };
    toolbar.updateToolbarState();

    expect(item?.disabled.value).toBe(true);
    toolbar.destroy();
  });

  it('keeps a viewing-safe custom command enabled in viewing mode', () => {
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          customItems: [
            {
              type: 'dropdown',
              id: 'mode',
              label: 'Mode',
              command: 'document-mode',
              options: [{ id: 'editing', label: 'Editing' }],
            },
          ],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      ...normalized.options,
    });
    const item = toolbar.getToolbarItemByName('mode');

    toolbar.snapshot = {
      commands: {
        'document-mode': { enabled: true, disabled: false, active: false, supported: true, value: 'viewing' },
      },
    };
    toolbar.updateToolbarState();

    expect(item?.disabled.value).toBe(false);
    toolbar.destroy();
  });

  it('keeps an explicitly disabled custom command disabled', () => {
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          customItems: [{ type: 'button', id: 'emphasis', label: 'Emphasis', command: 'bold', disabled: true }],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      ...normalized.options,
    });
    const item = toolbar.getToolbarItemByName('emphasis');

    toolbar.snapshot = {
      commands: { bold: { enabled: true, disabled: false, active: false, supported: true } },
    };
    toolbar.updateToolbarState();

    expect(item?.disabled.value).toBe(true);
    toolbar.destroy();
  });

  it('shows a font option label while matching the document font by value', () => {
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          fontOptions: [{ value: 'Arial', label: 'Corporate Sans', previewFamily: 'Arial, sans-serif' }],
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      ...normalized.options,
    });
    const fontFamily = toolbar.getToolbarItemByName('fontFamily');

    toolbar.snapshot = {
      commands: {
        'font-family': { enabled: true, disabled: false, active: false, supported: true, value: 'Arial' },
      },
    };
    toolbar.updateToolbarState();

    expect(fontFamily?.label.value).toBe('Corporate Sans');
    expect(fontFamily?.selectedValue.value).toBe('Arial');
    toolbar.destroy();
  });

  it('renders no built-in controls for an empty canonical items allowlist', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const normalized = normalizeUiConfig({
      ui: { toolbar: { container: toolbarContainer, items: {}, overflow: 'visible' } },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: normalized.container,
      ...normalized.options,
    });

    await nextTick();
    expect(toolbar.toolbarItems).toEqual([]);
    expect(toolbarContainer.querySelector('[data-item^="btn-"]')).toBeNull();
    toolbar.destroy();
  });

  it('measures only configured controls before deciding what overflows', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 300 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: { center: ['bold'] },
      responsiveToContainer: true,
    });

    expect(toolbar.toolbarItems.map((item) => item.name.value)).toContain('bold');
    expect(toolbar.overflowItems).toEqual([]);
    expect(toolbarContainer.querySelector('[aria-label="Overflow items"]')).toBeNull();
    toolbar.destroy();
  });

  it('counts sticky controls once when sizing a focused toolbar', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 100 });
    document.body.append(toolbarContainer);
    const normalized = normalizeUiConfig({
      ui: {
        toolbar: {
          container: toolbarContainer,
          items: { center: ['undo', 'bold'] },
          responsiveTo: 'container',
        },
      },
    }).toolbar;
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: normalized.container,
      ...normalized.options,
    });

    expect(toolbar.toolbarItems.map((item) => item.name.value)).toEqual(expect.arrayContaining(['undo', 'bold']));
    expect(toolbar.overflowItems).toEqual([]);
    toolbar.destroy();
  });

  it('keeps overflowed configured controls reachable without naming overflow in groups', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 300 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: {
        center: ['bold'],
        right: ['zoom', 'documentMode'],
      },
      responsiveToContainer: true,
    });

    expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('zoom');
    expect(toolbarContainer.querySelector('[aria-label="Overflow items"]')).not.toBeNull();
    toolbar.destroy();
  });

  it('keeps overflowed items in the configured order', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 80 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: { right: ['measurementUnit', 'zoom'] },
      responsiveToContainer: true,
    });

    expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['measurementUnit', 'zoom']);
    toolbar.destroy();
  });

  it('gives earlier configured items priority to stay visible when only some fit', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 140 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      // `measurementUnit` (52px) is declared far later than `bold`/`italic`
      // (32px each, and declared first) in the built-in registry, so a
      // registry-order partition keeps `bold`/`italic` visible and overflows
      // `measurementUnit` regardless of this configured order. Listing
      // `measurementUnit` first here means it should win the limited space
      // instead.
      groups: { right: ['measurementUnit', 'bold', 'italic'] },
      responsiveToContainer: true,
    });

    expect(toolbar.getToolbarItemByGroup('right').map((item) => item.name.value)).toEqual(['measurementUnit']);
    expect(toolbar.overflowItems.map((item) => item.name.value)).toEqual(['bold', 'italic']);
    toolbar.destroy();
  });

  it('keeps a focused linked-styles control reachable from overflow', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 1200 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: { center: ['linkedStyles'] },
      responsiveToContainer: true,
    });

    expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('linkedStyles');
    expect(toolbarContainer.querySelector('[aria-label="Overflow items"]')).not.toBeNull();
    toolbar.destroy();
  });

  it('renders the overflow trigger when a composition map contains only a side group', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 300 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: {
        left: ['zoom'],
      },
      responsiveToContainer: true,
    });

    expect(toolbar.overflowItems.map((item) => item.name.value)).toContain('zoom');
    expect(toolbarContainer.querySelector('[aria-label="Overflow items"]')).not.toBeNull();
    toolbar.destroy();
  });

  it('keeps excluded controls out of the responsive overflow menu', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 300 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: {
        left: ['zoom'],
      },
      excludeItems: ['zoom'],
      responsiveToContainer: true,
    });

    expect(toolbar.overflowItems.map((item) => item.name.value)).not.toContain('zoom');
    expect(toolbarContainer.querySelector('[aria-label="Overflow items"]')).toBeNull();
    toolbar.destroy();
  });

  it('keeps legacy toolbarButtonsExclude controls out of the responsive overflow menu (SD-5050)', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 300 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: {
        left: ['zoom'],
      },
      toolbarButtonsExclude: ['zoom'],
      responsiveToContainer: true,
    });

    expect(toolbar.overflowItems.map((item) => item.name.value)).not.toContain('zoom');
    expect(toolbarContainer.querySelector('[aria-label="Overflow items"]')).toBeNull();
    toolbar.destroy();
  });

  it('keeps a toolbarButtonsExclude control out of the overflow menu after narrowing (SD-5050)', async () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 1600 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: {
        // `fontFamily` is forced enabled regardless of command/selection
        // state (`shouldKeepEnabledForV1ToolbarParity` in built-in-toolbar.js)
        // and is not one of the sticky items that never overflow
        // (`stickyItemNames` in default-items.js), unlike e.g. `redo`, whose
        // default-disabled state (no real editor/undo-stack here) would
        // disable the overflow trigger itself and no-op the click below. It's
        // also the item the Linear report itself uses as its example.
        left: ['zoom', 'fontFamily'],
      },
      toolbarButtonsExclude: ['zoom'],
      responsiveToContainer: true,
    });

    try {
      // Model-level: dynamic rebuild (the same path a real resize triggers)
      // must not let the excluded item back into `overflowItems`.
      expect(toolbarContainer.querySelector('[data-item="btn-zoom"]')).toBeNull();
      // Very narrow, matching the width the file's other overflow-menu-opening
      // test uses, so every item -- not just the ones on a forced-hide list --
      // reliably lands in the overflow menu regardless of exact width math.
      Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 50 });
      toolbar.onToolbarResize();
      expect(toolbar.overflowItems.map((item) => item.name.value)).not.toContain('zoom');

      // DOM-level: the rendered menu content is teleported to `document.body`
      // (ToolbarDropdown.vue), not `toolbarContainer` -- assert against
      // `document.body` so a wrong container scope can't produce a false pass.
      window.dispatchEvent(new Event('resize'));
      await vi.waitFor(() => {
        expect(document.body.querySelector('[aria-label="Overflow items"]')).not.toBeNull();
      });

      const overflowTrigger = document.body.querySelector('[aria-label="Overflow items"]') as HTMLElement;
      overflowTrigger.click();

      // `.superdoc-toolbar-overflow` (OverflowMenu.vue) only wraps the
      // teleported menu's own items, never the main bar. The open transition
      // runs its own async watcher (ToolbarDropdown.vue), so poll for it
      // instead of assuming a fixed number of microtask ticks -- a single
      // `nextTick()` here is exactly what made this test flaky in a full
      // suite run (SD-5050 review).
      await vi.waitFor(() => {
        expect(document.body.querySelector('.superdoc-toolbar-overflow')).not.toBeNull();
      });

      const openedMenu = document.body.querySelector('.superdoc-toolbar-overflow')!;
      // Sanity: the menu actually opened and rendered an allowed item, so an
      // absent excluded item below isn't just a wrong selector.
      expect(openedMenu.querySelector('[data-item="btn-fontFamily"]')).not.toBeNull();
      expect(openedMenu.querySelector('[data-item="btn-zoom"]')).toBeNull();
    } finally {
      toolbar.destroy();
    }
  });

  it('unions excludeItems and toolbarButtonsExclude instead of one replacing the other', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 300 });
    document.body.append(toolbarContainer);

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      groups: {
        left: ['zoom', 'undo', 'redo'],
      },
      excludeItems: ['zoom'],
      toolbarButtonsExclude: ['undo'],
      responsiveToContainer: true,
    });

    const allNames = [...toolbar.toolbarItems, ...toolbar.overflowItems].map((item) => item.name.value);
    expect(allNames).not.toContain('zoom');
    expect(allNames).not.toContain('undo');
    expect(allNames).toContain('redo');
    toolbar.destroy();
  });

  it('honors excludeItems from ui.toolbar and toolbarButtonsExclude from legacy modules.toolbar together', () => {
    const toolbarContainer = document.createElement('div');
    Object.defineProperty(toolbarContainer, 'offsetWidth', { configurable: true, value: 1600 });
    document.body.append(toolbarContainer);

    const normalized = normalizeUiConfig({
      ui: { toolbar: { excludeItems: ['zoom'] } },
      modules: { toolbar: { toolbarButtonsExclude: ['undo'] } },
    }).toolbar;

    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: toolbarContainer,
      ...normalized.options,
      groups: { left: ['zoom', 'undo', 'redo'] },
      responsiveToContainer: true,
    });

    const names = toolbar.toolbarItems.map((item) => item.name.value);
    expect(names).not.toContain('zoom');
    expect(names).not.toContain('undo');
    expect(names).toContain('redo');
    toolbar.destroy();
  });

  it('routes string-valued custom commands through the async shared command controller', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      customButtons: [
        {
          type: 'button',
          name: 'clear',
          tooltip: 'Clear formatting',
          icon: '<svg />',
          command: 'clear-formatting',
        },
      ],
    });
    const execute = vi.fn();
    const executeAsync = vi.fn(() => Promise.resolve(true));
    toolbar.ui.commands.execute = execute;
    toolbar.ui.commands.executeAsync = executeAsync;

    toolbar.emitCommand({ item: toolbar.getToolbarItemByName('clear') });

    expect(executeAsync).toHaveBeenCalledWith('clear-formatting');
    expect(execute).not.toHaveBeenCalled();
    toolbar.destroy();
  });

  // The Link control keeps its accessible name through the real toolbar sync,
  // not just through `onActivate`/`onDeactivate`. `updateToolbarState()` has a
  // dedicated `link` handler that writes `attributes` directly, so a fix applied
  // only to the item's own handlers would still leave `ToolbarButton.vue`
  // rendering "undefined …" into its live region on the first snapshot.
  it('keeps the link accessible name across updateToolbarState with and without an href', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    const link = toolbar.getToolbarItemByName('link');
    expect(link, 'expected a link item on the built-in toolbar').toBeTruthy();
    expect(link!.attributes.value.ariaLabel).toBe('Link dropdown');

    // A snapshot carrying an href: the control is on a link.
    toolbar.snapshot = { commands: { link: { active: true, disabled: false, value: 'https://example.com' } } };
    toolbar.updateToolbarState();
    expect(link!.attributes.value.href).toBe('https://example.com');
    expect(link!.attributes.value.ariaLabel, 'href sync must not drop the label').toBe('Link dropdown');

    // A snapshot with no href: the caret left the link.
    toolbar.snapshot = { commands: { link: { active: false, disabled: false, value: null } } };
    toolbar.updateToolbarState();
    expect(link!.attributes.value.href).toBeUndefined();
    expect(link!.attributes.value.ariaLabel, 'clearing the href must not drop the label').toBe('Link dropdown');

    toolbar.destroy();
  });

  it('runs a built-in command and refreshes after settlement', async () => {
    let boldApplied = false;
    const bold = vi.fn(() => {
      boldApplied = true;
      return { success: true };
    });
    const doc = makeCommandDoc({ format: { bold } });
    const current = doc.selection.current;
    doc.selection.current = () => ({ ...current(), activeMarks: boldApplied ? ['bold'] : [] });
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost({ activeEditor: { doc } }),
    });
    const boldItem = toolbar.getToolbarItemByName('bold');
    await vi.waitFor(() => expect(boldItem?.disabled.value).toBe(false));
    expect(boldItem?.active.value).toBe(false);

    toolbar.emitCommand({ item: boldItem });

    await vi.waitFor(() => expect(boldItem?.active.value).toBe(true));
    expect(bold).toHaveBeenCalledTimes(1);
    toolbar.destroy();
  });

  it('does not create a Vue app when no toolbar container resolves', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
      selector: '#missing-toolbar',
    });

    expect(toolbar.app).toBeUndefined();
    expect(toolbar.getToolbarItemByName('bold')).toBeTruthy();
    toolbar.destroy();
  });

  it('returns focus to the V2 editor that owned the selection after selecting a document mode', async () => {
    const toolbarContainer = document.createElement('div');
    const firstEditorSurface = document.createElement('div');
    firstEditorSurface.tabIndex = 0;
    const selectedEditorSurface = document.createElement('div');
    selectedEditorSurface.setAttribute('role', 'textbox');
    selectedEditorSurface.setAttribute('aria-label', 'SuperDoc body (v2)');
    selectedEditorSurface.tabIndex = 0;
    document.body.append(toolbarContainer, firstEditorSurface, selectedEditorSurface);

    const firstEditor = {
      id: 'editor-1',
      focus: vi.fn(() => firstEditorSurface.focus()),
    };
    const selectedEditor = {
      id: 'editor-2',
      focus: vi.fn(() => selectedEditorSurface.focus()),
    };
    let toolbar: BuiltInToolbar;
    const setDocumentMode = vi.fn(() => toolbar.setActiveEditor(firstEditor));
    toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost({ activeEditor: selectedEditor, setDocumentMode }),
      selector: toolbarContainer,
    });

    const trigger = toolbarContainer.querySelector<HTMLElement>('[aria-label="Document mode"]');
    expect(trigger).not.toBeNull();
    trigger?.click();

    const suggestingOption = await waitForElement(() =>
      [...document.querySelectorAll<HTMLElement>('[data-item="btn-documentMode-option"]')].find((option) =>
        option.textContent?.includes('Suggesting'),
      ),
    );
    await vi.waitFor(() =>
      expect(document.querySelector('[data-item="btn-documentMode-option"]')).toBe(document.activeElement),
    );

    suggestingOption.click();
    await nextTick();
    await Promise.resolve();

    expect(setDocumentMode).toHaveBeenCalledWith('suggesting');
    expect(toolbar.getToolbarItemByName('documentMode')?.expand.value).toBe(false);
    expect(selectedEditor.focus).toHaveBeenCalled();
    expect(firstEditor.focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(selectedEditorSurface);
    toolbar.destroy();
  });

  it('returns focus to the V2 editor after selecting an alignment', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const setAlignment = vi.fn(() => ({ success: true }));
    const { editorSurface, focus, host } = makeFocusableHost({ format: { paragraph: { setAlignment } } });
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      selector: toolbarContainer,
      groups: { center: ['textAlign'] },
      hideButtons: false,
    });
    toolbar.getToolbarItemByName('textAlign')!.disabled.value = false;
    await nextTick();

    const trigger = toolbarContainer.querySelector<HTMLElement>('[aria-label="Text align"]');
    expect(trigger).not.toBeNull();
    trigger?.click();
    const centerOption = await waitForElement(() => document.querySelector<HTMLElement>('[aria-label="Align center"]'));
    expect(document.activeElement).not.toBe(editorSurface);

    centerOption.click();
    await nextTick();

    await vi.waitFor(() =>
      expect(setAlignment).toHaveBeenCalledWith({
        target: { kind: 'block', nodeType: 'paragraph', nodeId: 'P1' },
        alignment: 'center',
      }),
    );
    expect(toolbar.getToolbarItemByName('textAlign')?.expand.value).toBe(false);
    expect(focus).toHaveBeenCalled();
    expect(document.activeElement).toBe(editorSurface);
    toolbar.destroy();
  });

  it('returns focus to the V2 editor after selecting a line height', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const setSpacing = vi.fn(() => ({ success: true }));
    const { editorSurface, focus, host } = makeFocusableHost({ format: { paragraph: { setSpacing } } });
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      selector: toolbarContainer,
      groups: { center: ['lineHeight'] },
      hideButtons: false,
    });
    toolbar.getToolbarItemByName('lineHeight')!.disabled.value = false;
    await nextTick();

    const trigger = toolbarContainer.querySelector<HTMLElement>('[aria-label="Line height"]');
    expect(trigger).not.toBeNull();
    trigger?.click();
    const option = await waitForElement(() =>
      [...document.querySelectorAll<HTMLElement>('[data-item="btn-lineHeight-option"]')].find((element) =>
        element.textContent?.includes('1.15'),
      ),
    );
    expect(document.activeElement).not.toBe(editorSurface);

    option.click();
    await nextTick();

    await vi.waitFor(() =>
      expect(setSpacing).toHaveBeenCalledWith({
        target: { kind: 'block', nodeType: 'paragraph', nodeId: 'P1' },
        line: 276,
        lineRule: 'auto',
      }),
    );
    expect(toolbar.getToolbarItemByName('lineHeight')?.expand.value).toBe(false);
    expect(focus).toHaveBeenCalled();
    expect(document.activeElement).toBe(editorSurface);
    toolbar.destroy();
  });

  it('keeps focus in the link form when a V2 link command cannot run', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const { editorSurface, focus, host } = makeFocusableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      selector: toolbarContainer,
      groups: { center: ['link'] },
      hideButtons: false,
    });
    toolbar.getToolbarItemByName('link')!.disabled.value = false;
    await nextTick();

    const trigger = toolbarContainer.querySelector<HTMLElement>('[aria-label="Link dropdown"]');
    expect(trigger).not.toBeNull();
    trigger?.click();
    await nextTick();
    await nextTick();
    const urlInput = document.querySelector<HTMLInputElement>('.link-input-ctn input[name="link"]');
    expect(urlInput).not.toBeNull();
    expect(document.activeElement).not.toBe(editorSurface);
    if (urlInput) {
      urlInput.value = 'superdoc.dev';
      urlInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await nextTick();

    document.querySelector<HTMLElement>('[data-item="btn-link-apply"]')?.click();
    await nextTick();

    await vi.waitFor(() =>
      expect(document.querySelector('.link-input-ctn [role="alert"]')?.textContent).toContain('Could not apply link'),
    );
    expect(toolbar.getToolbarItemByName('link')?.expand.value).toBe(true);
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(editorSurface);
    toolbar.destroy();
  });

  it('shows the AI toolbar item only when modules.ai is configured', () => {
    const withoutAi = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    const withAi = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost({ config: { modules: { ai: {} } } }),
    });

    expect(withoutAi.getToolbarItemByName('ai')).toBeUndefined();
    expect(withAi.getToolbarItemByName('ai')).toBeTruthy();

    withoutAi.destroy();
    withAi.destroy();
  });

  it('keeps v1 toolbar controls enabled for missing selection reasons only', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });

    toolbar.snapshot = {
      ...toolbar.snapshot,
      commands: {
        ...toolbar.snapshot?.commands,
        bold: { disabled: true, reason: 'range-selection-required' },
        'text-color': { disabled: true, reason: 'range-selection-required' },
        'text-align': { disabled: true, reason: 'selection-required' },
        'bullet-list': { disabled: true, supported: true },
        'numbered-list': { disabled: true, supported: true },
        'document-mode': { disabled: false, value: 'editing' },
      },
    };
    toolbar.updateToolbarState();

    expect(toolbar.getToolbarItemByName('bold')?.disabled.value).toBe(false);
    expect(toolbar.getToolbarItemByName('color')?.disabled.value).toBe(false);
    expect(toolbar.getToolbarItemByName('textAlign')?.disabled.value).toBe(false);
    expect(toolbar.getToolbarItemByName('list')?.disabled.value).toBe(false);
    expect(toolbar.getToolbarItemByName('numberedlist')?.disabled.value).toBe(false);

    toolbar.snapshot = {
      ...toolbar.snapshot,
      commands: {
        ...toolbar.snapshot?.commands,
        bold: { disabled: true, reason: 'document-readonly' },
        'document-mode': { disabled: false, value: 'editing' },
      },
    };
    toolbar.updateToolbarState();

    expect(toolbar.getToolbarItemByName('bold')?.disabled.value).toBe(true);
    toolbar.destroy();
  });

  it.each([
    ['fontFamily', 'font-family'],
    ['fontSize', 'font-size'],
  ])('gates %s for deleted text and restores its caret behavior (SD-5963)', (name, command) => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    toolbar.snapshot = {
      ...toolbar.snapshot,
      commands: {
        ...toolbar.snapshot?.commands,
        [command]: { disabled: true, reason: 'deleted-text-formatting-unsupported' },
      },
    };
    toolbar.updateToolbarState();
    expect(toolbar.getToolbarItemByName(name)?.disabled.value).toBe(true);
    toolbar.snapshot = {
      ...toolbar.snapshot,
      commands: {
        ...toolbar.snapshot?.commands,
        [command]: { disabled: true, reason: 'range-selection-required' },
      },
    };
    toolbar.updateToolbarState();
    expect(toolbar.getToolbarItemByName(name)?.disabled.value).toBe(false);
    toolbar.destroy();
  });

  describe('font feedback without a target (SD-8372)', () => {
    function createToolbar() {
      return new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
      });
    }

    function applyFonts(toolbar: BuiltInToolbar, family: string | null, size: string | null, noTarget = false) {
      const state = (value: string | null) => ({
        disabled: noTarget,
        value,
        ...(noTarget ? { reason: 'range-selection-required' } : {}),
      });
      toolbar.snapshot = {
        commands: {
          'font-family': state(family),
          'font-size': state(size),
          'document-mode': { value: 'editing' },
        },
      };
      toolbar.updateToolbarState();
    }

    function expectFonts(toolbar: BuiltInToolbar, family: string, size: string) {
      for (const [name, label] of [
        ['fontFamily', family],
        ['fontSize', size],
      ]) {
        const item = toolbar.getToolbarItemByName(name);
        expect(item?.label.value).toBe(label);
        if (!label) expect(item?.selectedValue.value).toBe('');
        else expect(item?.selectedValue.value).toBeTruthy();
      }
    }

    it('starts blank and follows resolved, mixed and no-target snapshots without executing formatting', () => {
      const toolbar = createToolbar();
      const execute = vi.spyOn(toolbar.ui.commands, 'execute');
      expectFonts(toolbar, '', '');
      applyFonts(toolbar, null, null, true);
      expectFonts(toolbar, '', '');
      expect(toolbar.getToolbarItemByName('fontFamily')?.disabled.value).toBe(false);
      expect(toolbar.getToolbarItemByName('fontSize')?.disabled.value).toBe(false);
      for (const [family, size] of [
        ['Calibri', '11'],
        ['Times New Roman', '14'],
        ['Calibri', '11'],
        [null, '11'],
        ['Times New Roman', null],
        [null, null],
        ['Times New Roman', '11'],
        ['Calibri', '11'],
      ]) {
        applyFonts(toolbar, family, size);
        expectFonts(toolbar, family ?? '', size ?? '');
      }
      applyFonts(toolbar, null, null, true);
      expectFonts(toolbar, '', '');
      expect(execute).not.toHaveBeenCalled();
      toolbar.destroy();
    });

    it.each(['snapshot', 'editor'])('clears stale labels on loss of %s and resolves a replacement target', (lost) => {
      const toolbar = createToolbar();
      applyFonts(toolbar, 'Times New Roman', '14');
      expectFonts(toolbar, 'Times New Roman', '14');
      const editor = toolbar.activeEditor;
      if (lost === 'snapshot') toolbar.snapshot = null;
      else {
        if (toolbar.superdoc) toolbar.superdoc.activeEditor = null;
        toolbar.activeEditor = null;
      }
      toolbar.updateToolbarState();
      expectFonts(toolbar, '', '');
      toolbar.activeEditor = editor;
      applyFonts(toolbar, null, null, true);
      expectFonts(toolbar, '', '');
      applyFonts(toolbar, 'Calibri', '11');
      expectFonts(toolbar, 'Calibri', '11');
      applyFonts(toolbar, null, null, true);
      expectFonts(toolbar, '', '');
      applyFonts(toolbar, 'Times New Roman', '14');
      expectFonts(toolbar, 'Times New Roman', '14');
      toolbar.destroy();
    });

    it('preserves resolved feedback when entering viewing mode', () => {
      const toolbar = createToolbar();
      applyFonts(toolbar, 'Calibri', '11');
      toolbar.snapshot = {
        commands: {
          'document-mode': { value: 'viewing' },
          'font-family': { disabled: true, value: 'Calibri' },
          'font-size': { disabled: true, value: '11' },
        },
      };
      toolbar.updateToolbarState();
      expectFonts(toolbar, 'Calibri', '11');
      expect(toolbar.getToolbarItemByName('fontFamily')?.disabled.value).toBe(true);
      expect(toolbar.getToolbarItemByName('fontSize')?.disabled.value).toBe(true);
      toolbar.destroy();
    });

    it.each(['resolved', 'missing', 'mixed'])('projects %s font feedback after a viewing-mode resize', (feedback) => {
      const toolbar = createToolbar();
      const execute = vi.spyOn(toolbar.ui.commands, 'execute');
      applyFonts(toolbar, 'Calibri', '11');
      toolbar.snapshot = {
        commands: {
          'document-mode': { value: 'viewing' },
          ...(feedback === 'missing'
            ? {}
            : {
                'font-family': { disabled: true, value: feedback === 'resolved' ? 'Calibri' : null },
                'font-size': { disabled: true, value: feedback === 'resolved' ? '11' : null },
              }),
        },
      };
      toolbar.updateToolbarState();
      expectFonts(toolbar, feedback === 'resolved' ? 'Calibri' : '', feedback === 'resolved' ? '11' : '');
      const previousFamily = toolbar.getToolbarItemByName('fontFamily');
      toolbar.onToolbarResize();
      expect(toolbar.getToolbarItemByName('fontFamily')).not.toBe(previousFamily);
      expectFonts(toolbar, feedback === 'resolved' ? 'Calibri' : '', feedback === 'resolved' ? '11' : '');
      expect(toolbar.getToolbarItemByName('fontFamily')?.disabled.value).toBe(true);
      expect(toolbar.getToolbarItemByName('fontSize')?.disabled.value).toBe(true);
      expect(execute).not.toHaveBeenCalled();
      toolbar.destroy();
    });

    it('keeps two host font selections independent', () => {
      const first = createToolbar();
      const second = createToolbar();
      applyFonts(first, 'Calibri', '11');
      expectFonts(second, '', '');
      applyFonts(second, 'Times New Roman', '14');
      expectFonts(first, 'Calibri', '11');
      applyFonts(first, null, null, true);
      expectFonts(first, '', '');
      expectFonts(second, 'Times New Roman', '14');
      first.destroy();
      second.destroy();
    });
  });

  it('blanks the font-family field for a mixed (multi-font) selection', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });

    const applyFontState = (state: Record<string, unknown>) => {
      toolbar.snapshot = {
        ...toolbar.snapshot,
        commands: {
          ...toolbar.snapshot?.commands,
          'font-family': state,
          'document-mode': { disabled: false, value: 'editing' },
        },
      };
      toolbar.updateToolbarState();
    };

    // A single resolved family shows that family.
    applyFontState({ disabled: false, value: 'Times New Roman' });
    expect(toolbar.getToolbarItemByName('fontFamily')?.label.value).toBe('Times New Roman');

    // A range selection that resolves to no single family blanks the field.
    applyFontState({ disabled: false, value: null });
    expect(toolbar.getToolbarItemByName('fontFamily')?.label.value).toBe('');
    expect(toolbar.getToolbarItemByName('fontFamily')?.selectedValue.value).toBe('');

    applyFontState({ disabled: true, value: null, reason: 'range-selection-required' });
    expect(toolbar.getToolbarItemByName('fontFamily')?.label.value).toBe('');
    expect(toolbar.getToolbarItemByName('fontFamily')?.selectedValue.value).toBe('');

    toolbar.destroy();
  });

  it('blanks the font-size field when the selected runs have mixed sizes', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    const item = toolbar.getToolbarItemByName('fontSize');

    const applyFontSizeState = (state: Record<string, unknown>) => {
      toolbar.snapshot = {
        ...toolbar.snapshot,
        commands: {
          ...toolbar.snapshot?.commands,
          'font-size': state,
          'document-mode': { disabled: false, value: 'editing' },
        },
      };
      toolbar.updateToolbarState();
    };

    applyFontSizeState({ disabled: false, active: false, value: undefined });
    expect(item?.label.value).toBe('');
    expect(item?.selectedValue.value).toBe('');

    applyFontSizeState({ disabled: false, active: false, value: '11' });
    expect(item?.label.value).toBe('11');
    expect(item?.selectedValue.value).toBe('11pt');

    applyFontSizeState({ disabled: true, active: false, reason: 'range-selection-required' });
    expect(item?.label.value).toBe('');
    expect(item?.selectedValue.value).toBe('');
    toolbar.destroy();
  });

  it('projects the linked-style dropdown options from the ui.styles quick gallery', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    const quickGallery = [
      { id: 'Heading1', name: 'Heading 1', preview: { available: true, css: { fontWeight: 700 } } },
      { id: 'Normal', name: 'Normal' },
    ];
    toolbar.ui.styles.getQuickGallery = () => quickGallery;
    toolbar.ui.styles.getActiveParagraphStyle = () => ({
      styleId: 'Normal',
      styleName: 'Normal',
      mixed: false,
      diagnostics: [],
    });

    expect(toolbar.getLinkedStyleOptions()).toBe(quickGallery);
    expect(toolbar.getActiveLinkedStyleId()).toBe('Normal');
    toolbar.destroy();
  });

  it('keeps an active named paragraph style available outside the quick gallery', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    const active = { id: 'DemoHeading', name: 'Demo Heading', type: 'paragraph' };
    const gallery = [{ id: 'Heading1', name: 'Heading 1', type: 'paragraph' }];
    toolbar.ui.styles.getCatalog = ((input?: { view?: string }) => ({
      items: input?.view === 'quickGallery' ? gallery : [active, ...gallery],
      styles: [active, ...gallery],
    })) as never;
    toolbar.ui.styles.getQuickGallery = () => gallery as never;
    toolbar.ui.styles.getActiveParagraphStyle = () => ({
      styleId: 'DemoHeading',
      styleName: 'Demo Heading',
      mixed: false,
      diagnostics: [],
    });
    const options = toolbar.getLinkedStyleOptions();
    expect(options.map(({ id }) => id)).toEqual(['DemoHeading', 'Heading1']);
    expect(toolbar.getLinkedStyleOptions()).toBe(options);
    toolbar.destroy();
  });

  it('loads and refreshes linked styles when the dropdown opens during document loading', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const getCatalog = vi.fn(async (input?: { view?: string }) => ({
      version: 'style-catalog/v1',
      revision: 'rev-1',
      view: input?.view ?? 'all',
      defaults: { paragraphStyleId: 'Normal', characterStyleId: null, tableStyleId: null },
      items: input?.view === 'quickGallery' ? [{ id: 'Heading1', name: 'Heading 1' }] : [],
      styles: [
        { id: 'Normal', name: 'Normal', visibility: { quickGallery: false } },
        { id: 'Heading1', name: 'Heading 1', visibility: { quickGallery: true } },
      ],
      sourceStatus: null,
      diagnostics: [],
    }));
    const host = makeHost({
      activeEditor: {
        id: 'editor-1',
        doc: {
          getNodeById: () => ({ node: { kind: 'paragraph', paragraph: { styleRef: 'Normal' } } }),
          selection: {
            current: () => ({
              empty: false,
              target: { kind: 'text', segments: [{ blockId: 'P1', range: { start: 0, end: 4 } }] },
              selectionTarget: {
                kind: 'selection',
                start: { kind: 'text', blockId: 'P1', offset: 0 },
                end: { kind: 'text', blockId: 'P1', offset: 4 },
              },
              activeMarks: [],
              activeCommentIds: [],
              activeChangeIds: [],
              text: 'Body',
            }),
          },
          styles: { getCatalog, paragraph: { setStyle: vi.fn() } },
        },
        host: {
          getDocumentLoadingSnapshot: () => ({ sourceStage: 'source-loading' }),
          subscribeDocumentLoading: () => () => {},
          getForegroundMutationState: () => ({ active: 0, pending: 0 }),
          events: { subscribe: () => () => {} },
        },
      },
    });
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
      selector: toolbarContainer,
      groups: { center: ['linkedStyles'] },
      hideButtons: false,
    });

    expect(getCatalog).not.toHaveBeenCalled();
    toolbarContainer.querySelector<HTMLElement>('[data-item="btn-linkedStyles"]')?.click();
    let headingOption: HTMLElement | null = null;
    await vi.waitFor(() => {
      headingOption = document.querySelector('[data-linked-style-id="Heading1"]');
      expect(headingOption).not.toBeNull();
    });
    expect(document.activeElement).toBe(headingOption);
    expect(headingOption?.tabIndex).toBe(0);
    expect(getCatalog).toHaveBeenCalledWith({ includePreview: true });
    expect(getCatalog).toHaveBeenCalledWith({ view: 'quickGallery', includePreview: true });
    toolbar.getToolbarItemByName('linkedStyles')!.expand.value = false;
    await nextTick();
    await nextTick();
    toolbar.destroy();
  });

  it('shows a loading row in the open linked-styles dropdown until the style catalogue settles', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const catalogReads: Array<() => void> = [];
    const getCatalog = vi.fn(
      (input?: { view?: string }) =>
        new Promise((resolve) => {
          catalogReads.push(() =>
            resolve({
              version: 'style-catalog/v1',
              revision: 'rev-1',
              view: input?.view ?? 'all',
              defaults: { paragraphStyleId: 'Normal', characterStyleId: null, tableStyleId: null },
              items: input?.view === 'quickGallery' ? [{ id: 'Heading1', name: 'Heading 1' }] : [],
              styles: [{ id: 'Heading1', name: 'Heading 1', visibility: { quickGallery: true } }],
              sourceStatus: null,
              diagnostics: [],
            }),
          );
        }),
    );
    const toolbar = new BuiltInToolbar({
      i18n: ENGLISH_I18N,
      highContrastMode: createHighContrastMode(),
      superdoc: makeHost({
        activeEditor: {
          id: 'editor-1',
          doc: { styles: { getCatalog, paragraph: { setStyle: vi.fn() } } },
          host: {
            getDocumentLoadingSnapshot: () => ({ sourceStage: 'complete' }),
            subscribeDocumentLoading: () => () => {},
            getForegroundMutationState: () => ({ active: 0, pending: 0 }),
            events: { subscribe: () => () => {} },
          },
        },
      }),
      selector: toolbarContainer,
      groups: { center: ['linkedStyles'] },
      hideButtons: false,
    });
    const toolbarNotifications = vi.fn();
    const unsubscribe = toolbar.ui?.toolbar.subscribe(toolbarNotifications);

    const trigger = toolbarContainer.querySelector<HTMLElement>('[data-item="btn-linkedStyles"]');
    expect(trigger).not.toBeNull();
    if (trigger) await new DOMWrapper(trigger).trigger('click');
    const loadingRow = await vi.waitFor(() => {
      const row = document.querySelector<HTMLElement>('[data-item="btn-linkedStyles-loading"]');
      expect(row?.textContent?.trim()).toBe('Loading styles…');
      return row;
    });
    expect(loadingRow?.closest('.linked-style-buttons')?.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector('[data-linked-style-id="Heading1"]')).toBeNull();
    await vi.waitFor(() => expect(getCatalog).toHaveBeenCalledWith({ includePreview: true }));

    toolbarNotifications.mockClear();
    for (const settle of catalogReads.splice(0)) settle();
    await vi.waitFor(() => expect(getCatalog).toHaveBeenCalledWith({ view: 'quickGallery', includePreview: true }));
    for (const settle of catalogReads.splice(0)) settle();

    await vi.waitFor(() => {
      expect(document.querySelector('[data-linked-style-id="Heading1"]')).not.toBeNull();
    });
    expect(toolbarNotifications).not.toHaveBeenCalled();
    expect(document.querySelector('[data-item="btn-linkedStyles-loading"]')).toBeNull();
    expect(document.querySelector('.linked-style-buttons')?.hasAttribute('aria-busy')).toBe(false);
    unsubscribe?.();
    const linkedStyles = toolbar.getToolbarItemByName('linkedStyles');
    if (linkedStyles) linkedStyles.expand.value = false;
    await nextTick();
    toolbar.destroy();
    toolbarContainer.remove();
  });

  it('shows the empty row instead of loading when the style catalogue read fails', async () => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const getCatalog = vi.fn(() => Promise.reject(new Error('catalog unavailable')));
    const toolbar = new BuiltInToolbar({
      i18n: ENGLISH_I18N,
      highContrastMode: createHighContrastMode(),
      superdoc: makeHost({
        activeEditor: {
          id: 'editor-1',
          doc: { styles: { getCatalog, paragraph: { setStyle: vi.fn() } } },
          host: {
            getDocumentLoadingSnapshot: () => ({ sourceStage: 'complete' }),
            subscribeDocumentLoading: () => () => {},
            getForegroundMutationState: () => ({ active: 0, pending: 0 }),
            events: { subscribe: () => () => {} },
          },
        },
      }),
      selector: toolbarContainer,
      groups: { center: ['linkedStyles'] },
      hideButtons: false,
    });

    const trigger = toolbarContainer.querySelector<HTMLElement>('[data-item="btn-linkedStyles"]');
    expect(trigger).not.toBeNull();
    if (trigger) await new DOMWrapper(trigger).trigger('click');
    await vi.waitFor(() => expect(getCatalog).toHaveBeenCalled());

    await vi.waitFor(() => {
      expect(document.querySelector('[data-item="btn-linkedStyles-empty"]')?.textContent?.trim()).toBe(
        'No styles available',
      );
    });
    expect(document.querySelector('[data-item="btn-linkedStyles-loading"]')).toBeNull();
    expect(document.querySelector('.linked-style-buttons')?.hasAttribute('aria-busy')).toBe(false);
    const linkedStyles = toolbar.getToolbarItemByName('linkedStyles');
    if (linkedStyles) linkedStyles.expand.value = false;
    await nextTick();
    toolbar.destroy();
    toolbarContainer.remove();
  });

  it('routes a selected linked-style catalogue item through the linked-style command as a style id', async () => {
    const setStyle = vi.fn(() => ({ success: true }));
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost({ activeEditor: { doc: makeCommandDoc({ styles: { paragraph: { setStyle } } }) } }),
    });
    let activeStyleId: string | null = 'Heading1';
    toolbar.ui.styles.getQuickGallery = () => [{ id: 'Heading1', name: 'Heading 1' }];
    toolbar.ui.styles.getActiveParagraphStyle = () => ({
      styleId: activeStyleId,
      styleName: activeStyleId ? 'Heading 1' : null,
      mixed: activeStyleId == null,
      diagnostics: [],
    });

    const linkedStyles = toolbar.getToolbarItemByName('linkedStyles');
    const option = linkedStyles?.nestedOptions.value[0] as {
      render: () => { children?: Array<{ props?: Record<string, unknown> }> };
    };
    const vnode = option.render();
    const linkedStyleVNode = Array.isArray(vnode.children) ? vnode.children[0] : null;
    const props = linkedStyleVNode?.props as {
      onSelect?: (style: unknown) => void;
      selectedOption?: string;
      styles?: Array<{ id: string; name: string }>;
    };

    expect(props.styles?.map((style) => style.id)).toEqual(['Heading1']);
    expect(props.selectedOption).toBe('Heading1');
    props.onSelect?.({ id: 'Heading1', name: 'Heading 1' });

    await vi.waitFor(() =>
      expect(setStyle).toHaveBeenCalledWith({
        target: { kind: 'block', nodeType: 'paragraph', nodeId: 'P1' },
        styleId: 'Heading1',
      }),
    );

    activeStyleId = null;
    const mixedVNode = option.render();
    const mixedLinkedStyleVNode = Array.isArray(mixedVNode.children) ? mixedVNode.children[0] : null;
    expect((mixedLinkedStyleVNode?.props as { selectedOption?: string | null } | undefined)?.selectedOption).toBeNull();
    toolbar.destroy();
  });

  it('routes a row "Update to match selection" through ui.styles.updateToMatchSelection', async () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    const receipt = { success: true, changed: true };
    const updateToMatchSelection = vi.fn(async () => receipt);
    toolbar.ui.styles.updateToMatchSelection = updateToMatchSelection as never;
    toolbar.ui.styles.getQuickGallery = () => [{ id: 'Heading1', name: 'Heading 1' }];

    const option = toolbar.getToolbarItemByName('linkedStyles')?.nestedOptions.value[0] as {
      render: () => { children?: Array<{ props?: Record<string, unknown> }> };
    };
    const vnode = option.render();
    const props = (Array.isArray(vnode.children) ? vnode.children[0]?.props : null) as {
      onUpdate?: (style: unknown) => void;
      updateLabel?: string;
    };
    expect(props.updateLabel).toBe('Update to match selection');

    props.onUpdate?.({ id: 'Heading1', name: 'Heading 1' });
    await vi.waitFor(() => expect(updateToMatchSelection).toHaveBeenCalledWith({ styleId: 'Heading1' }));
    expect(await toolbar.updateLinkedStyleToMatchSelection('Heading1')).toBe(receipt);
    expect(await toolbar.updateLinkedStyleToMatchSelection('')).toBeNull();
    toolbar.destroy();
  });

  it('shows the active linked-style display name from shared command state', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    toolbar.snapshot = {
      commands: {
        'document-mode': { value: 'editing', disabled: false },
        'linked-style': {
          disabled: false,
          enabled: true,
          supported: true,
          active: false,
          value: { styleId: 'Heading1', styleName: 'Heading 1' },
        },
      },
    };

    toolbar.updateToolbarState();
    expect(toolbar.getToolbarItemByName('linkedStyles')?.label.value).toBe('Heading 1');
    expect(toolbar.getToolbarItemByName('linkedStyles')?.disabled.value).toBe(false);
    toolbar.destroy();
  });

  it('returns an empty linked-style option list when the styles surface is unreachable', () => {
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: makeHost(),
    });
    expect(toolbar.getLinkedStyleOptions()).toEqual([]);
    expect(toolbar.getActiveLinkedStyleId()).toBeNull();
    toolbar.destroy();
  });

  it('ships toolbar-scoped svg sizing so externally mounted toolbar icons render', () => {
    const testDir = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(resolve(testDir, '../../assets/styles/elements/superdoc.css'), 'utf8');

    expect(css).toContain('.superdoc-toolbar svg');
    expect(css).toContain('pointer-events: none');
  });

  /**
   * `useToolbarItem` throws on three shapes, and until #1098 nothing caught
   * those throws. One malformed custom entry escaped `#makeToolbarItems` and
   * the toolbar never finished building, so a consumer lost every built-in
   * item over one of their own buttons. Observed in the browser too: all 39
   * rendered items disappeared.
   */
  describe('a malformed custom button does not take the toolbar with it', () => {
    const invalid = {
      noName: { type: 'button', label: 'Nameless', icon: '<i></i>', command: () => {} },
      unknownType: { type: 'definitelyNotAType', name: 'weird', icon: '<i></i>', command: () => {} },
      noType: { name: 'untyped', label: 'L', icon: '<i></i>', command: () => {} },
      noAffordance: { type: 'button', name: 'bare', command: () => {} },
      labelWithoutDefaultLabel: { type: 'button', name: 'liveLabelOnly', label: 'Save', command: () => {} },
    } as const;

    for (const [key, item] of Object.entries(invalid)) {
      it(`skips ${key} and keeps the built-in items`, () => {
        const toolbar = new BuiltInToolbar({
          highContrastMode: createHighContrastMode(),
          i18n: ENGLISH_I18N,
          superdoc: makeHost(),
          customButtons: [item],
          hideButtons: false,
        });

        // The built-ins are all still there, which is the whole point.
        expect(toolbar.getToolbarItemByName('bold')).toBeTruthy();
        expect(toolbar.toolbarItems.length).toBeGreaterThan(10);
        // And the entry that could not be built is simply absent.
        expect(toolbar.toolbarItems.some((i) => i.name?.value === (item as { name?: string }).name)).toBe(false);
        toolbar.destroy();
      });
    }

    it('reports the entry it skipped instead of failing silently', () => {
      // Items are built during construction, so there is no instance to attach
      // a listener to yet. Spying on the prototype is what lets the emit be
      // observed at the only moment it happens.
      const emitted: Array<[string, { error: Error; itemName: string | null }]> = [];
      const spy = vi.spyOn(BuiltInToolbar.prototype, 'emit').mockImplementation(function (
        this: unknown,
        event: string,
        payload: unknown,
      ) {
        if (event === 'exception') emitted.push([event, payload as { error: Error; itemName: string | null }]);
        return true;
      });

      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        customButtons: [invalid.noAffordance],
        hideButtons: false,
      });
      spy.mockRestore();

      expect(emitted).toHaveLength(1);
      const [, payload] = emitted[0];
      expect(payload.itemName).toBe('bare');
      // Actionable: names the entry and the field that would fix it.
      expect(payload.error.message).toContain('bare');
      expect(payload.error.message).toContain('defaultLabel');
      toolbar.destroy();
    });

    /**
     * Its own case because it fails differently from the others. A `null` or a
     * bare string in `options` is read unguarded while rendering
     * (`option.key`, `option.label` in `ToolbarDropdown.vue`), so it threw
     * inside Vue's render rather than at construction, which the surrounding
     * catch cannot contain: the app tore down and the toolbar disappeared.
     * Rejecting it at construction is what moves it into the recoverable path.
     */
    it('rejects a dropdown whose rows are not all objects', () => {
      const emitted: Array<{ error: Error; itemName: string | null }> = [];
      const spy = vi.spyOn(BuiltInToolbar.prototype, 'emit').mockImplementation(function (
        this: unknown,
        event: string,
        payload: unknown,
      ) {
        if (event === 'exception') emitted.push(payload as { error: Error; itemName: string | null });
        return true;
      });

      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        customButtons: [
          {
            type: 'dropdown',
            name: 'badRows',
            label: 'Bad rows',
            options: [{ label: 'Fine', key: 'fine' }, null, 'plain string'],
          },
          { type: 'button', name: 'survivor', icon: '<i></i>', command: () => {} },
        ],
        hideButtons: false,
      });
      spy.mockRestore();

      expect(toolbar.getToolbarItemByName('badRows')).toBeFalsy();
      // The built-ins and the valid sibling are untouched.
      expect(toolbar.getToolbarItemByName('bold')).toBeTruthy();
      expect(toolbar.getToolbarItemByName('survivor')).toBeTruthy();

      // And it says which entry and how many rows, rather than failing mute.
      expect(emitted).toHaveLength(1);
      expect(emitted[0].itemName).toBe('badRows');
      expect(emitted[0].error.message).toContain('badRows');
      expect(emitted[0].error.message).toContain('2 row(s)');
      toolbar.destroy();
    });

    /**
     * `#makeToolbarItems` runs on every throttled window resize and on font or
     * active-editor changes, so reporting from inside it fired once per
     * rebuild: a static configuration error became unbounded noise in consumer
     * telemetry for a mistake that cannot change without a reconfigure.
     * Measured before the fix as 1 exception at construction and 3 after two
     * resizes.
     */
    it('reports an unbuildable entry once, not once per rebuild', () => {
      const emitted: Array<{ itemName: string | null }> = [];
      const spy = vi.spyOn(BuiltInToolbar.prototype, 'emit').mockImplementation(function (
        this: unknown,
        event: string,
        payload: unknown,
      ) {
        if (event === 'exception') emitted.push(payload as { itemName: string | null });
        return true;
      });

      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        customButtons: [invalid.noAffordance],
        hideButtons: false,
      });
      expect(emitted).toHaveLength(1);

      // Every rebuild path the toolbar exposes, none of which the consumer
      // triggered and none of which changes the entry.
      toolbar.onToolbarResize();
      toolbar.onToolbarResize();
      toolbar.setActiveEditor({ id: 'editor-2' });
      spy.mockRestore();

      expect(emitted).toHaveLength(1);
      // Still skipped on each of those rebuilds, which is the half that must
      // not regress while the reporting is quietened.
      expect(toolbar.getToolbarItemByName('bare')).toBeFalsy();
      expect(toolbar.getToolbarItemByName('bold')).toBeTruthy();
      toolbar.destroy();
    });

    it('gives the host its own payload object, not the toolbar one', () => {
      // Two channels, two audiences: a toolbar listener that mutates what it
      // receives must not change what the host sees.
      const hostPayloads: Array<Record<string, unknown>> = [];
      const host = makeHost();
      (host as unknown as { emit: (e: string, p: unknown) => void }).emit = (event, p) => {
        if (event === 'exception') hostPayloads.push(p as Record<string, unknown>);
      };

      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        customButtons: [invalid.noAffordance],
        hideButtons: false,
      });

      expect(hostPayloads).toHaveLength(1);
      // `itemName` is the discriminator the public union documents for this
      // variant, so the host can route it without a cast.
      expect(hostPayloads[0].itemName).toBe('bare');
      toolbar.destroy();
    });

    /**
     * A sparse array is the case the first version of this check missed:
     * `filter` skips holes, so `new Array(2)` with one row assigned reported
     * zero unusable rows, and the spread then turned the hole into
     * `undefined` -- the value `ToolbarDropdown` dereferences while rendering.
     * Reachable from any JavaScript config that builds its rows by index.
     */
    it('rejects a dropdown whose rows are a sparse array', () => {
      const sparseRows = new Array(2);
      sparseRows[0] = { label: 'Only', key: 'only' };

      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        customButtons: [
          { type: 'dropdown', name: 'sparse', label: 'Sparse', options: sparseRows },
          { type: 'button', name: 'sibling', icon: '<i></i>', command: () => {} },
        ],
        hideButtons: false,
      });

      expect(toolbar.getToolbarItemByName('sparse')).toBeFalsy();
      expect(toolbar.getToolbarItemByName('sibling')).toBeTruthy();
      expect(toolbar.getToolbarItemByName('bold')).toBeTruthy();
      toolbar.destroy();
    });

    it('reports each nameless entry, not just the first', () => {
      // Two distinct entries failing the same way are two mistakes. Keying
      // the report-once set on the name alone collapsed them into one, so a
      // consumer could not tell how many of their entries were broken.
      const emitted: Array<{ itemName: string | null }> = [];
      const spy = vi.spyOn(BuiltInToolbar.prototype, 'emit').mockImplementation(function (
        this: unknown,
        event: string,
        payload: unknown,
      ) {
        if (event === 'exception') emitted.push(payload as { itemName: string | null });
        return true;
      });

      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        // Neither carries a name, and both fail the affordance check.
        customButtons: [{ type: 'button' }, { type: 'button' }],
        hideButtons: false,
      });
      expect(emitted).toHaveLength(2);

      // Still deduplicated across rebuilds, which is the property that must
      // survive making the key finer.
      toolbar.onToolbarResize();
      spy.mockRestore();
      expect(emitted).toHaveLength(2);
      toolbar.destroy();
    });

    it('shields the host payload from a toolbar listener that mutates it', () => {
      // The copy has to be taken before the toolbar emit, not at the host
      // emit: a toolbar listener runs synchronously inside `this.emit`, so a
      // copy taken afterwards already carries its changes and the isolation
      // is nominal only.
      const hostPayloads: Array<Record<string, unknown>> = [];
      const host = makeHost();
      (host as unknown as { emit: (e: string, p: unknown) => void }).emit = (event, p) => {
        if (event === 'exception') hostPayloads.push(p as Record<string, unknown>);
      };

      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: host,
        customButtons: [{ type: 'button', name: 'boom', icon: '<i></i>', command: 'definitelyNotACommand' }],
        hideButtons: false,
      });
      toolbar.on('exception', (payload: Record<string, unknown>) => {
        payload.itemName = 'mutated-by-listener';
      });

      // A real post-construction failure: an unknown string command throws
      // inside `emitCommand`, which catches and reports it -- the moment when
      // toolbar listeners exist and the ordering matters.
      const item = toolbar.getToolbarItemByName('boom');
      expect(item).toBeTruthy();
      toolbar.emitCommand({ item, argument: undefined, option: undefined });

      expect(hostPayloads).toHaveLength(1);
      expect(hostPayloads[0].itemName).toBe('boom');
      toolbar.destroy();
    });

    it('keeps the valid entries beside the skipped one', () => {
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        customButtons: [invalid.noAffordance, { type: 'button', name: 'good', icon: '<i></i>', command: () => {} }],
        hideButtons: false,
      });

      expect(toolbar.getToolbarItemByName('good')).toBeTruthy();
      expect(toolbar.getToolbarItemByName('bare')).toBeFalsy();
      toolbar.destroy();
    });
  });

  it('names defaultLabel rather than label when a button has no affordance', () => {
    // The check tests `defaultLabel`; the message used to say "label", so a
    // consumer whose button already had `label: 'Save'` was told to add one.
    expect(() => useToolbarItem({ type: 'button', name: 'liveLabelOnly', label: 'Save' })).toThrow(/defaultLabel/);
  });

  /**
   * Names have to be unique because `data-item` is derived from them. The
   * survey showed a duplicate and a built-in collision both rendering a second
   * control under an existing id, with neither responding: a toolbar that
   * looks configured and is not.
   */
  describe('custom button names must be unique', () => {
    it('skips a second entry that reuses a custom name', () => {
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        customButtons: [
          { type: 'button', name: 'dup', icon: '<i>1</i>', command: () => {} },
          { type: 'button', name: 'dup', icon: '<i>2</i>', command: () => {} },
        ],
        hideButtons: false,
      });

      expect(toolbar.toolbarItems.filter((i) => i.name?.value === 'dup')).toHaveLength(1);
      toolbar.destroy();
    });

    it('skips an entry that collides with a built-in name and keeps the built-in', () => {
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        customButtons: [{ type: 'button', name: 'bold', icon: '<i></i>', command: () => {} }],
        hideButtons: false,
      });

      const bolds = toolbar.toolbarItems.filter((i) => i.name?.value === 'bold');
      expect(bolds).toHaveLength(1);
      // The surviving one is the built-in, not the replacement.
      expect(bolds[0].isCustomToolbarItem).toBeFalsy();
      toolbar.destroy();
    });

    it.each(['search', 'font-family'])('reserves the omitted built-in name %s', (reservedName) => {
      const emitted: Array<{ itemName: string | null }> = [];
      const spy = vi.spyOn(BuiltInToolbar.prototype, 'emit').mockImplementation(function (
        this: unknown,
        event: string,
        payload: unknown,
      ) {
        if (event === 'exception') emitted.push(payload as { itemName: string | null });
        return true;
      });
      const normalized = normalizeUiConfig({
        ui: {
          toolbar: {
            items: { center: ['bold'] },
            customItems: [{ type: 'button', id: reservedName, label: 'Custom', onSelect: () => {} }],
          },
        },
      }).toolbar;
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        superdoc: makeHost(),
        ...normalized.options,
      });
      spy.mockRestore();

      expect(toolbar.getToolbarItemByName(reservedName)).toBeFalsy();
      expect(emitted).toHaveLength(1);
      expect(emitted[0].itemName).toBe(reservedName);
      toolbar.destroy();
    });
  });
});
