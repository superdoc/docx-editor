import { ENGLISH_I18N } from '../../core/i18n/create-i18n.js';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { BuiltInToolbar } from '../../internal/toolbar/built-in-toolbar.js';
import { createSuperDocUI } from './create-super-doc-ui.js';
import type { SuperDocLike, SuperDocUI } from './types.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';

const controllers: SuperDocUI[] = [];

interface DrivableHost {
  host: Record<string, unknown>;
  applied: unknown[];
}

function makeDrivableHost(): DrivableHost {
  const listeners = new Map<string, Set<() => void>>();
  const applied: unknown[] = [];
  let listSeed: 'bullet' | 'ordered' | null = null;

  const emit = (event: string) => {
    for (const handler of [...(listeners.get(event) ?? [])]) handler();
  };

  const host: Record<string, unknown> = {
    activeEditor: {
      id: 'editor-1',
      editorVersion: 2,
      editCommands: {
        getSnapshot: () => ({
          commands: {
            'lists.apply': { disabled: false, supported: true, value: { seed: listSeed } },
          },
        }),
        lists: {
          apply: (input: unknown) => {
            applied.push(input);
            const kind = (input as { kind?: string } | null)?.kind;
            listSeed = kind === 'bullet' || kind === 'ordered' ? kind : null;
            emit('document-mode-change');
            return true;
          },
        },
      },
    },
    config: { documentMode: 'editing', rulers: false, layoutEngineOptions: { showFormattingMarks: false } },
    fonts: { getDocumentFontOptions: () => [] },
    on: (event: string, handler: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    },
    off: (event: string, handler: () => void) => listeners.get(event)?.delete(handler),
    emit,
    toggleRuler: vi.fn(),
    toggleFormattingMarks: vi.fn(),
    setShowFormattingMarks: vi.fn(),
  };

  let owned: SuperDocUI | null = null;
  Object.defineProperty(host, 'ui', {
    get() {
      if (!owned) {
        owned = createSuperDocUI({ superdoc: host as SuperDocLike });
        controllers.push(owned);
      }
      return owned;
    },
  });

  return { host, applied };
}

function toolbarListActive(toolbar: BuiltInToolbar): boolean | undefined {
  const item = toolbar.getToolbarItemByName('list') as { active?: { value?: unknown } } | undefined;
  return item ? Boolean(item.active?.value) : undefined;
}

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy();
  document.body.innerHTML = '';
});

describe('an application that builds its own controller beside the built-in toolbar', () => {
  it('propagates a custom-controller action to the toolbar', () => {
    const { host, applied } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const independent = createSuperDocUI({ superdoc: host as SuperDocLike });
    controllers.push(independent);

    expect(independent.commands.execute('bullet-list')).toBe(true);

    expect(applied).toEqual([{ kind: 'bullet', behavior: 'toggle' }]);
    expect(host.ui).not.toBe(independent);
    expect((host.ui as SuperDocUI).commands.get('bullet-list').getState().active).toBe(true);

    toolbar.destroy();
  });

  it('propagates a toolbar action to the custom controller', () => {
    const { host, applied } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const independent = createSuperDocUI({ superdoc: host as SuperDocLike });
    controllers.push(independent);

    expect((host.ui as SuperDocUI).commands.execute('bullet-list')).toBe(true);

    expect(applied).toEqual([{ kind: 'bullet', behavior: 'toggle' }]);
    expect(independent.commands.get('bullet-list').getState().active).toBe(true);

    toolbar.destroy();
  });

  it('leaves the toolbar working after the custom controller is destroyed', () => {
    const { host, applied } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const independent = createSuperDocUI({ superdoc: host as SuperDocLike });

    independent.destroy();

    expect((host.ui as SuperDocUI).commands.execute('bullet-list')).toBe(true);
    expect(applied).toEqual([{ kind: 'bullet', behavior: 'toggle' }]);
    expect((host.ui as SuperDocUI).commands.get('bullet-list').getState().active).toBe(true);

    toolbar.destroy();
  });

  it('leaves the custom controller working after the toolbar is destroyed', () => {
    const { host, applied } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const independent = createSuperDocUI({ superdoc: host as SuperDocLike });
    controllers.push(independent);

    toolbar.destroy();

    expect(independent.commands.execute('bullet-list')).toBe(true);
    expect(applied).toEqual([{ kind: 'bullet', behavior: 'toggle' }]);
    expect(independent.commands.get('bullet-list').getState().active).toBe(true);
  });
});

describe('a toolbar that fails to construct', () => {
  it('leaves nothing of itself attached to the shared controller', () => {
    const { host } = makeDrivableHost();
    const ui = host.ui as SuperDocUI;
    const ghostId = '__builtin_toolbar__ghost';

    expect(ui.commands.get(ghostId).getState().supported).toBe(false);

    const originalOn = host.on as (event: string, handler: () => void) => void;
    host.on = () => {
      throw new Error('host refused the subscription');
    };

    expect(
      () =>
        new BuiltInToolbar({
          highContrastMode: createHighContrastMode(),
          i18n: ENGLISH_I18N,
          superdoc: host,
          customButtons: [{ type: 'button', name: 'ghost', tooltip: 'g', icon: '<svg/>', command: () => true }],
        }),
    ).toThrow('host refused the subscription');

    host.on = originalOn;
    expect(ui.commands.get(ghostId).getState().supported).toBe(false);

    expect(ui.commands.execute('bullet-list')).toBe(true);
  });
});

describe('an application reading superdoc.ui beside the built-in toolbar', () => {
  it('shows the same command state to the toolbar and to a custom panel', () => {
    const { host } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const panel = host.ui as SuperDocUI;

    expect(panel.commands.execute('bullet-list')).toBe(true);
    expect(panel.commands.get('bullet-list').getState().active).toBe(true);
    expect(toolbarListActive(toolbar)).toBe(true);

    toolbar.destroy();
  });

  it('reflects a toolbar-routed change in the custom panel', () => {
    const { host, applied } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const panel = host.ui as SuperDocUI;

    expect((host.ui as SuperDocUI).commands.execute('bullet-list')).toBe(true);

    expect(applied).toEqual([{ kind: 'bullet', behavior: 'toggle' }]);
    expect(panel.commands.get('bullet-list').getState().active).toBe(true);
    expect(toolbarListActive(toolbar)).toBe(true);

    toolbar.destroy();
  });

  it('keeps a custom panel alive when the built-in toolbar is destroyed', () => {
    const { host, applied } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const panel = host.ui as SuperDocUI;

    toolbar.destroy();

    expect(panel.commands.execute('bullet-list')).toBe(true);
    expect(applied).toEqual([{ kind: 'bullet', behavior: 'toggle' }]);
    expect(panel.commands.get('bullet-list').getState().active).toBe(true);
  });

  it('disables the toolbar control for a command the panel reports unavailable', () => {
    const { host } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const panel = host.ui as SuperDocUI;

    const state = panel.commands.get('bold').getState();
    expect(state.supported).toBe(false);
    expect(state.reason).toBe('document-api-unavailable');

    const item = toolbar.getToolbarItemByName('bold') as { disabled?: { value?: unknown } } | undefined;
    expect(item).toBeDefined();
    expect(Boolean(item?.disabled?.value)).toBe(true);

    toolbar.destroy();
  });

  it('keeps the toolbar working when a custom panel unsubscribes and resubscribes', () => {
    const { host } = makeDrivableHost();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: host,
    });
    const panel = host.ui as SuperDocUI;

    const scope = panel.createScope();
    const seen: unknown[] = [];
    scope.select((state) => state.documentMode).subscribe((mode) => seen.push(mode));
    scope.dispose();

    expect(panel.commands.execute('bullet-list')).toBe(true);
    expect(toolbarListActive(toolbar)).toBe(true);

    const second = panel.createScope();
    const secondSeen: unknown[] = [];
    second.select((state) => state.documentMode).subscribe((mode) => secondSeen.push(mode));
    expect(panel.commands.get('bullet-list').getState().active).toBe(true);
    second.dispose();

    toolbar.destroy();
  });
});
