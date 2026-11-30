import { ENGLISH_I18N } from '../../core/i18n/create-i18n.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { createSuperDocUI } from './create-super-doc-ui.js';
import type { CommandState, SuperDocLike, SuperDocUI } from './types.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';

const dispatcher = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0, contextValue: null as unknown }));

vi.mock('react', () => {
  function useState<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void] {
    const index = dispatcher.cursor++;
    if (index >= dispatcher.slots.length) {
      dispatcher.slots[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
    }
    const set = (next: T | ((previous: T) => T)): void => {
      const previous = dispatcher.slots[index] as T;
      dispatcher.slots[index] = typeof next === 'function' ? (next as (p: T) => T)(previous) : next;
    };
    return [dispatcher.slots[index] as T, set];
  }
  function useRef<T>(initial: T): { current: T } {
    const index = dispatcher.cursor++;
    if (index >= dispatcher.slots.length) dispatcher.slots[index] = { current: initial };
    return dispatcher.slots[index] as { current: T };
  }
  return {
    createContext: () => ({ Provider: (props: unknown) => props }),
    createElement: (type: unknown, props: unknown) => ({ type, props }),
    useCallback: <T>(callback: T): T => callback,
    useRef,
    useContext: () => {
      if (!dispatcher.contextValue) throw new Error('No test context is bound.');
      return dispatcher.contextValue;
    },
    useEffect: (effect: () => void | (() => void)) => {
      effects.push(effect);
    },
    useState,
  };
});

const effects: Array<() => void | (() => void)> = [];

const { SuperDocUIProvider, useSuperDocCommand } = await import('./react.js');
const { SuperDoc } = await import('../../core/SuperDoc.js');
const { BuiltInToolbar } = await import('../../internal/toolbar/built-in-toolbar.js');

interface ContextValue {
  ui: SuperDocUI | null;
  host: SuperDocLike | null;
  setSuperDoc: (superdoc: SuperDocLike) => void;
}

function render(): ContextValue {
  dispatcher.cursor = 0;
  effects.length = 0;
  const element = SuperDocUIProvider({}) as unknown as { props: { value: ContextValue } };
  return element.props.value;
}

function runEffectsAndUnmount(): void {
  for (const effect of effects) {
    const cleanup = effect();
    if (typeof cleanup === 'function') cleanup();
  }
}

function makeHost(): { host: SuperDocLike; controller: SuperDocUI } {
  const host: Record<string, unknown> = {
    activeEditor: null,
    config: {},
    on: () => {},
    off: () => {},
  };
  const controller = createSuperDocUI({ superdoc: host as SuperDocLike });
  host.ui = controller;
  return { host: host as SuperDocLike, controller };
}

const controllers: SuperDocUI[] = [];

function host(): SuperDocLike {
  const made = makeHost();
  controllers.push(made.controller);
  return made.host;
}

function hostWithoutUi(): SuperDocLike {
  return { activeEditor: null, config: {}, on: () => {}, off: () => {} } as unknown as SuperDocLike;
}

beforeEach(() => {
  dispatcher.slots.length = 0;
  dispatcher.cursor = 0;
  dispatcher.contextValue = null;
  effects.length = 0;
});

const instances: Array<{ destroy: () => void }> = [];

function realSuperDoc() {
  const selector = document.createElement('div');
  document.body.append(selector);
  const superdoc = new SuperDoc({ selector, telemetry: { enabled: false } } as never);
  instances.push(superdoc as unknown as { destroy: () => void });
  return superdoc;
}

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy();
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
});

describe('SuperDocUIProvider — ownership', () => {
  it('publishes the host-owned controller rather than a new one', () => {
    const superdoc = host();

    render().setSuperDoc(superdoc);

    expect(render().ui).toBe(superdoc.ui);
  });

  it('publishes null until a SuperDoc instance is bound', () => {
    expect(render().ui).toBeNull();
    expect(render().host).toBeNull();
  });

  it('does not destroy the controller when it unmounts', () => {
    const superdoc = host();
    const destroySpy = vi.spyOn(superdoc.ui as SuperDocUI, 'destroy');

    render().setSuperDoc(superdoc);
    render();
    runEffectsAndUnmount();

    expect(destroySpy).not.toHaveBeenCalled();
  });

  it('does not destroy the previous controller when it rebinds', () => {
    const first = host();
    const second = host();
    const firstDestroy = vi.spyOn(first.ui as SuperDocUI, 'destroy');

    render().setSuperDoc(first);
    render().setSuperDoc(second);

    expect(firstDestroy).not.toHaveBeenCalled();
    expect(render().ui).toBe(second.ui);
  });

  it('builds a controller for a structural host that carries none', () => {
    render().setSuperDoc(hostWithoutUi());

    expect(render().ui).not.toBeNull();
  });

  it('destroys only the controller it built itself, on unmount', () => {
    render().setSuperDoc(hostWithoutUi());
    const created = render().ui as SuperDocUI;
    const destroySpy = vi.spyOn(created, 'destroy');

    render();
    runEffectsAndUnmount();

    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('releases a self-built controller when it rebinds to a real instance', () => {
    render().setSuperDoc(hostWithoutUi());
    const created = render().ui as SuperDocUI;
    const destroySpy = vi.spyOn(created, 'destroy');

    const real = host();
    render().setSuperDoc(real);

    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(render().ui).toBe(real.ui);
  });
});

describe('useSuperDocCommand — execution', () => {
  it('fails closed before binding and routes through the bound controller', async () => {
    dispatcher.contextValue = { ui: null, host: null, setSuperDoc: () => {} } satisfies ContextValue;
    let command = useSuperDocCommand('bold');

    expect(command.execute()).toBe(false);
    await expect(command.executeAsync()).resolves.toBe(false);

    dispatcher.slots.length = 0;
    dispatcher.cursor = 0;
    dispatcher.contextValue = null;

    const superdoc = host();
    render().setSuperDoc(superdoc);
    const bound = render();
    const execute = vi.spyOn(bound.ui!.commands, 'execute').mockReturnValue(true);
    const executeAsync = vi.spyOn(bound.ui!.commands, 'executeAsync').mockResolvedValue(true);

    dispatcher.slots.length = 0;
    dispatcher.cursor = 0;
    dispatcher.contextValue = bound;
    command = useSuperDocCommand('bold');

    expect(command.execute('payload')).toBe(true);
    await expect(command.executeAsync('payload')).resolves.toBe(true);
    expect(execute).toHaveBeenCalledWith('bold', 'payload');
    expect(executeAsync).toHaveBeenCalledWith('bold', 'payload');
  });

  it('reads and observes the current command when its id changes', () => {
    const unsubscribeBold = vi.fn();
    const unsubscribeItalic = vi.fn();
    const states = {
      bold: { enabled: true, active: true, supported: true },
      italic: { enabled: false, active: false, supported: true },
    };
    const listeners: Partial<Record<keyof typeof states, (state: CommandState) => void>> = {};
    const ui = {
      commands: {
        get: (id: 'bold' | 'italic') => ({
          getState: () => states[id],
          observe: (listener: (state: CommandState) => void) => {
            listeners[id] = listener;
            return () => {
              delete listeners[id];
              (id === 'bold' ? unsubscribeBold : unsubscribeItalic)();
            };
          },
        }),
      },
    } as unknown as SuperDocUI;
    dispatcher.contextValue = { ui, host: null, setSuperDoc: () => {} } satisfies ContextValue;

    let command = useSuperDocCommand('bold');
    const stopBold = effects[0]?.();
    dispatcher.cursor = 0;
    effects.length = 0;
    command = useSuperDocCommand('bold');
    expect(command.active).toBe(true);

    listeners.bold?.({ enabled: true, active: false, supported: true });
    dispatcher.cursor = 0;
    effects.length = 0;
    command = useSuperDocCommand('bold');
    expect(command.active).toBe(false);

    if (typeof stopBold === 'function') stopBold();
    dispatcher.cursor = 0;
    effects.length = 0;
    command = useSuperDocCommand('italic');
    const stopItalic = effects[0]?.();
    dispatcher.cursor = 0;
    effects.length = 0;
    command = useSuperDocCommand('italic');

    expect(command.enabled).toBe(false);
    expect(command.active).toBe(false);
    expect(unsubscribeBold).toHaveBeenCalledTimes(1);
    if (typeof stopItalic === 'function') stopItalic();
    expect(unsubscribeItalic).toHaveBeenCalledTimes(1);
  });
});

describe('useSuperDocCommand — id switch', () => {
  it('serves the new command state on the render that changes id', () => {
    const states = {
      bold: { enabled: true, active: true, supported: true },
      italic: { enabled: false, active: false, supported: true },
    };
    const ui = {
      commands: {
        get: (id: 'bold' | 'italic') => ({ getState: () => states[id], observe: () => () => {} }),
      },
    } as unknown as SuperDocUI;
    dispatcher.slots.length = 0;
    dispatcher.cursor = 0;
    dispatcher.contextValue = { ui, host: null, setSuperDoc: () => {} } satisfies ContextValue;

    let command = useSuperDocCommand('bold');
    effects[0]?.();
    expect(command.active).toBe(true);

    dispatcher.cursor = 0;
    effects.length = 0;
    command = useSuperDocCommand('italic');
    expect(command.enabled).toBe(false);
    expect(command.active).toBe(false);
  });
});

describe('SuperDocUIProvider — against a real SuperDoc', () => {
  it('publishes the same controller the built-in toolbar reads', () => {
    const superdoc = realSuperDoc();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: superdoc as never,
    });

    const context = render();
    context.setSuperDoc(superdoc as unknown as SuperDocLike);
    const published = render().ui;

    expect(published).toBe(superdoc.ui);
    expect((toolbar as unknown as { ui: unknown }).ui).toBe(superdoc.ui);

    toolbar.destroy();
  });

  it('leaves the toolbar working when the provider unmounts and remounts', () => {
    const superdoc = realSuperDoc();
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: superdoc as never,
    });

    const context = render();
    context.setSuperDoc(superdoc as unknown as SuperDocLike);
    render();
    runEffectsAndUnmount();

    const run = vi.fn(() => true);
    superdoc.ui.commands.register({ id: 'provider-remount-probe', execute: run });
    expect(toolbar.ui?.commands.execute('provider-remount-probe')).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);

    dispatcher.slots.length = 0;
    const second = render();
    second.setSuperDoc(superdoc as unknown as SuperDocLike);
    expect(render().ui?.commands.execute('provider-remount-probe')).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);

    toolbar.destroy();
  });

  it('stops publishing live state once the instance is destroyed', () => {
    const superdoc = realSuperDoc();
    const context = render();
    context.setSuperDoc(superdoc as unknown as SuperDocLike);
    const published = render().ui as SuperDocUI;

    superdoc.destroy();

    expect(published.document.getSnapshot().ready).toBe(false);
    expect(published.commands.get('bold').getState().enabled).toBe(false);
  });
});
