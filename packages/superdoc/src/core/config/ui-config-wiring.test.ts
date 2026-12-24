import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flushPromises } from '@vue/test-utils';
import { defineComponent, h, watch } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import SuperDocSource from '../../SuperDoc.vue?raw';
import { normalizeUiConfig } from './normalize-ui-config.js';
import type { SuperDoc } from '../SuperDoc.js';
import type { Config, SurfaceResolver } from '../types/index.js';

const receivedEditorOptions = vi.hoisted((): Record<string, unknown>[] => []);

vi.mock('../v2-integration/v2-integration.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../v2-integration/v2-integration.js')>();
  return {
    ...actual,
    loadDefaultV2IntegrationOrFallback: () => Promise.resolve(),
    createDefaultV2Integration: () => ({
      ...actual.createStubV2Integration(),
      EditorComponent: defineComponent({
        name: 'EditorOptionsRecorder',
        props: { options: { type: Object, required: true }, documentId: String },
        setup(props) {
          watch(
            () => props.options,
            (options) => receivedEditorOptions.push(options),
            { immediate: true },
          );
          return () => h('div');
        },
      }),
    }),
  };
});

const blankDocx = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../shared/common/data/blank.docx'),
);

type ShellWidths = { selector: number; [elementId: string]: number };

const withClientWidth = (element: HTMLElement, width: number) => {
  Object.defineProperty(element, 'clientWidth', { configurable: true, get: () => width });
  return element;
};

const mountedShells = new Set<SuperDoc>();

afterEach(() => {
  for (const superdoc of mountedShells) superdoc.destroy();
  mountedShells.clear();
  document.body.innerHTML = '';
});

const mountShell = async (config: Partial<Config>, widths: ShellWidths = { selector: 0 }) => {
  const { SuperDoc } = await import('../SuperDoc.js');
  const { selector: selectorWidth, ...elementWidths } = widths;
  const selector = withClientWidth(document.createElement('div'), selectorWidth);
  const toolbarHost = document.createElement('div');
  toolbarHost.id = 'toolbar-host';
  document.body.append(selector, toolbarHost);
  for (const [id, width] of Object.entries(elementWidths)) {
    const element = withClientWidth(document.createElement('div'), width);
    element.id = id;
    document.body.append(element);
  }
  const optionsBefore = receivedEditorOptions.length;
  const superdoc = new SuperDoc({
    selector,
    document: new File([blankDocx], 'blank.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
    telemetry: { enabled: false },
    ...config,
  });
  mountedShells.add(superdoc);
  await vi.waitFor(() => expect(receivedEditorOptions.length).toBeGreaterThan(optionsBefore));
  return { superdoc, toolbarHost };
};

const latestEditorOptions = () => receivedEditorOptions.at(-1);

const reevaluateEditorOptions = async (superdoc: SuperDoc) => {
  const optionsBefore = receivedEditorOptions.length;
  superdoc.toggleRuler();
  await vi.waitFor(() => expect(receivedEditorOptions.length).toBeGreaterThan(optionsBefore));
};

const unmountShell = (superdoc: SuperDoc) => {
  mountedShells.delete(superdoc);
  superdoc.destroy();
  document.body.innerHTML = '';
};

describe('uiConfig reaches the runtime', () => {
  describe('toolbar mount decision', () => {
    const toolbarFor = async (config: Partial<Config>) => {
      const { superdoc, toolbarHost } = await mountShell(config);
      const result = {
        handle: superdoc.toolbar !== null,
        renderedInHost: toolbarHost.querySelector('[data-item]') !== null,
        renderedAnywhere: document.querySelector('[data-item]') !== null,
      };
      unmountShell(superdoc);
      return result;
    };

    it('does not mount when nothing asks for a toolbar', async () => {
      expect(await toolbarFor({})).toStrictEqual({ handle: false, renderedInHost: false, renderedAnywhere: false });
    });

    it('mounts from the top-level container alias', async () => {
      expect(await toolbarFor({ toolbar: '#toolbar-host' })).toStrictEqual({
        handle: true,
        renderedInHost: true,
        renderedAnywhere: true,
      });
    });

    it('mounts from ui.toolbar with a container', async () => {
      expect(await toolbarFor({ ui: { toolbar: { container: '#toolbar-host' } } })).toStrictEqual({
        handle: true,
        renderedInHost: true,
        renderedAnywhere: true,
      });
    });

    it('creates the handle for ui.toolbar: true even with nowhere to render', async () => {
      expect(await toolbarFor({ ui: { toolbar: true } })).toStrictEqual({
        handle: true,
        renderedInHost: false,
        renderedAnywhere: false,
      });
    });

    it('does not mount when ui.toolbar is false, even with a container', async () => {
      expect(await toolbarFor({ toolbar: '#toolbar-host', ui: { toolbar: false } })).toStrictEqual({
        handle: false,
        renderedInHost: false,
        renderedAnywhere: false,
      });
    });

    it('does not mount under ui: false, even with a container', async () => {
      expect(await toolbarFor({ toolbar: '#toolbar-host', ui: false })).toStrictEqual({
        handle: false,
        renderedInHost: false,
        renderedAnywhere: false,
      });
    });

    it('still mounts from the legacy module block', async () => {
      expect(await toolbarFor({ modules: { toolbar: { selector: '#toolbar-host' } } })).toStrictEqual({
        handle: true,
        renderedInHost: true,
        renderedAnywhere: true,
      });
    });
  });

  describe('editor options derived from the profile', () => {
    it('disables the context menu when the surface is off', () => {
      expect(normalizeUiConfig({ ui: false }).contextMenu.enabled).toBe(false);
      expect(normalizeUiConfig({ ui: { contextMenu: false } }).contextMenu.enabled).toBe(false);
      expect(normalizeUiConfig({ disableContextMenu: true }).contextMenu.enabled).toBe(false);
    });

    describe('link popover resolver', () => {
      const resolverOf = (config: Partial<Config>) => normalizeUiConfig(config).linkPopover.options.popoverResolver;

      it('leaves an unconfigured surface with no resolver and no veto', () => {
        const config: Partial<Config> = { selector: '#e' };
        const ui = normalizeUiConfig(config).linkPopover;

        expect(ui.options.popoverResolver).toBeUndefined();
        expect(ui.suppressed).toBe(false);
        expect(ui.enabled).toBe(false);
      });

      it('carries a canonical resolver through to the reader', () => {
        const resolver = vi.fn();

        expect(resolverOf({ ui: { linkPopover: { popoverResolver: resolver } } })).toBe(resolver);
        expect(normalizeUiConfig({ ui: { linkPopover: { popoverResolver: resolver } } }).linkPopover.enabled).toBe(
          true,
        );
      });

      it('still honors the legacy spelling on its own', () => {
        const resolver = vi.fn();

        expect(resolverOf({ modules: { links: { popoverResolver: resolver } } })).toBe(resolver);
      });

      it('lets the canonical resolver win over the legacy one', () => {
        const canonical = vi.fn();
        const legacy = vi.fn();

        expect(
          resolverOf({
            ui: { linkPopover: { popoverResolver: canonical } },
            modules: { links: { popoverResolver: legacy } },
          }),
        ).toBe(canonical);
      });

      it('reports an opted-in surface with no resolver as unconfigured', () => {
        expect(normalizeUiConfig({ ui: { linkPopover: true } }).linkPopover.enabled).toBe(false);
        expect(resolverOf({ ui: { linkPopover: true } })).toBeUndefined();
      });

      it('withholds either spelling when the surface is off', () => {
        const resolver = vi.fn();
        const config = { ui: false, modules: { links: { popoverResolver: resolver } } } satisfies Partial<Config>;

        expect(resolverOf(config)).toBeUndefined();
        expect(normalizeUiConfig(config).linkPopover.suppressed).toBe(true);
        expect(config.modules.links.popoverResolver).toBe(resolver);

        expect(
          resolverOf({ ui: { linkPopover: false }, modules: { links: { popoverResolver: resolver } } }),
        ).toBeUndefined();
        expect(resolverOf({ ui: { linkPopover: false } })).toBeUndefined();
      });
    });

    it('forces content-control chrome off rather than passing undefined', () => {
      expect(normalizeUiConfig({ ui: false }).contentControls.enabled).toBe(false);
      expect(normalizeUiConfig({ ui: { contentControls: false } }).contentControls.enabled).toBe(false);
    });
  });

  describe('comments stay consistent across both spellings', () => {
    it('treats ui.comments: false the same as modules.comments: false', () => {
      expect(normalizeUiConfig({ ui: { comments: false } }).comments.enabled).toBe(false);
      expect(normalizeUiConfig({ modules: { comments: false } }).comments.enabled).toBe(false);
    });

    it('keeps comments on for the default config', () => {
      const config: Partial<Config> = { selector: '#e' };
      expect(normalizeUiConfig(config).comments.enabled).toBe(true);
    });

    it('panel: false hides the built-in panel and highlights reach the painter separately', async () => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      const superdoc = new SuperDoc({ selector, telemetry: { enabled: false }, ui: { comments: { panel: false } } });

      expect(superdoc.config.modules.comments).toBe(false);
      expect(superdoc.uiConfig.comments.highlights).toBe(true);
      expect(SuperDocSource).toContain('commentHighlights: proxy.$superdoc.uiConfig.comments.highlights');
      superdoc.destroy?.();
      document.body.innerHTML = '';
    });
  });

  describe('the legacy comments sentinel still carries policy', () => {
    it('coerces modules.comments: true before assigning the policy', async () => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      const superdoc = new SuperDoc({
        selector,
        telemetry: { enabled: false },
        // @ts-expect-error the legacy true sentinel is outside the declared type and is coerced to a block
        modules: { comments: true },
        interaction: { comments: { readOnly: true } },
      });

      expect(superdoc.config.modules.comments).toMatchObject({ readOnly: true });
      superdoc.destroy?.();
      document.body.innerHTML = '';
    });
  });

  describe('the resolved configs reach the instance', () => {
    const mount = async (config: Partial<Config>) => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      return new SuperDoc({ selector, telemetry: { enabled: false }, ...config });
    };

    it.each([undefined, false, true])('CASE-1 exposes normalized atomic block interaction (%s)', async (enabled) => {
      const superdoc = await mount({ interaction: { contentControls: { atomicLockedBlocks: enabled } } });
      try {
        expect(superdoc.interactionConfig).toMatchObject({ contentControls: { atomicLockedBlocks: enabled === true } });
      } finally {
        superdoc.destroy();
        document.body.innerHTML = '';
      }
    });

    it('exposes the resolved interaction policy', async () => {
      const superdoc = await mount({ interaction: { comments: { readOnly: true, allowResolve: false } } });

      expect(superdoc.interactionConfig.comments.level).toBe('read');
      expect(superdoc.interactionConfig.comments.readOnly).toBe(true);
      expect(superdoc.interactionConfig.comments.allowResolve).toBe(false);
      expect(superdoc.interactionConfig.trackedChanges.allowDecisions).toBe(false);
      superdoc.destroy?.();
      document.body.innerHTML = '';
    });

    it('exposes independent canonical comment and tracked-change capabilities', async () => {
      const superdoc = await mount({
        interaction: { comments: { level: 'read' }, trackedChanges: { allowDecisions: true } },
      });

      expect(superdoc.interactionConfig.comments).toEqual({
        level: 'read',
        readOnly: true,
        allowResolve: false,
      });
      expect(superdoc.interactionConfig.trackedChanges).toEqual({ allowDecisions: true });
      superdoc.destroy?.();
      document.body.innerHTML = '';
    });

    it('wires canonical hyperlink behavior under ui: false without exposing an internal profile', async () => {
      const onActivate = vi.fn();
      const superdoc = await mount({ ui: false, hyperlinks: { onActivate } });

      expect(superdoc.config.hyperlinks).toEqual({ onActivate });
      expect(SuperDocSource).toContain('normalizeHyperlinksConfig(proxy.$superdoc?.config)');
      expect(SuperDocSource).toContain('getActivationHandler: getHyperlinkActivationHandler');
      expect(SuperDocSource).toContain('getActivationHandlerSource: getHyperlinkActivationSource');
      expect(SuperDocSource).toContain('linkPopoverResolver: getHyperlinkActivationHandler()');
      expect(superdoc).not.toHaveProperty('hyperlinksConfig');
      superdoc.destroy?.();
      document.body.innerHTML = '';
    });

    it('exposes the resolved surfaces config', async () => {
      const resolver: SurfaceResolver = () => ({ type: 'none' });
      const superdoc = await mount({ surfaces: { resolver, dialog: { maxWidth: 480 } } });

      expect(superdoc.surfacesConfig.resolver).toBe(resolver);
      expect(superdoc.surfacesConfig.dialog).toMatchObject({ maxWidth: 480 });
      superdoc.destroy?.();
      document.body.innerHTML = '';
    });
  });

  describe('the context-menu toggle survives a remount', () => {
    it('honors a post-mount disable under the default profile', async () => {
      const { superdoc } = await mountShell({});
      expect(latestEditorOptions()?.disableContextMenu).toBe(false);

      superdoc.setDisableContextMenu(true);
      await reevaluateEditorOptions(superdoc);

      expect(latestEditorOptions()?.disableContextMenu).toBe(true);
      unmountShell(superdoc);
    });

    it('does not let a leftover legacy flag re-disable an explicit opt-in', async () => {
      const optedIn = await mountShell({ ui: { contextMenu: true }, disableContextMenu: true });
      expect(latestEditorOptions()?.disableContextMenu).toBe(false);
      unmountShell(optedIn.superdoc);

      const legacy = await mountShell({ disableContextMenu: true });
      expect(latestEditorOptions()?.disableContextMenu).toBe(true);
      unmountShell(legacy.superdoc);
    });

    it('will not let setDisableContextMenu re-enable a forbidden surface', async () => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      const superdoc = new SuperDoc({ selector, telemetry: { enabled: false }, ui: false });

      expect(superdoc.config.disableContextMenu).toBe(true);
      superdoc.setDisableContextMenu(false);
      expect(superdoc.config.disableContextMenu).toBe(true);

      superdoc.destroy?.();
      document.body.innerHTML = '';
    });

    it('still lets a legacy disableContextMenu instance re-enable at runtime', async () => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      const superdoc = new SuperDoc({ selector, telemetry: { enabled: false }, disableContextMenu: true });

      expect(superdoc.config.disableContextMenu).toBe(true);
      superdoc.setDisableContextMenu(false);
      expect(superdoc.config.disableContextMenu).toBe(false);

      superdoc.destroy?.();
      document.body.innerHTML = '';
    });

    it('still lets a permitted surface be toggled both ways', async () => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      const superdoc = new SuperDoc({ selector, telemetry: { enabled: false } });

      superdoc.setDisableContextMenu(true);
      expect(superdoc.config.disableContextMenu).toBe(true);
      superdoc.setDisableContextMenu(false);
      expect(superdoc.config.disableContextMenu).toBe(false);

      superdoc.destroy?.();
      document.body.innerHTML = '';
    });

    it('seeds the live flag on a real instance rather than adopting the raw value', async () => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      const superdoc = new SuperDoc({
        selector,
        telemetry: { enabled: false },
        ui: { contextMenu: true },
        disableContextMenu: true,
      });

      expect(superdoc.config.disableContextMenu).toBe(false);
      superdoc.destroy?.();
      document.body.innerHTML = '';
    });

    it('keeps a forbidden surface disabled regardless of the live value', async () => {
      for (const config of [{ ui: false }, { ui: { contextMenu: false } }] satisfies Partial<Config>[]) {
        const { superdoc } = await mountShell(config);
        expect(latestEditorOptions()?.disableContextMenu).toBe(true);

        superdoc.config.disableContextMenu = false;
        await reevaluateEditorOptions(superdoc);

        expect(latestEditorOptions()?.disableContextMenu).toBe(true);
        unmountShell(superdoc);
      }
    });
  });

  describe('the ruler veto leaves the runtime toggle reachable', () => {
    const vetoed = (config: Partial<Config>) => normalizeUiConfig(config).ruler.suppressed;

    it('does not veto the default profile, where the toggle starts off', () => {
      expect(vetoed({ selector: '#e' })).toBe(false);
      const config: Partial<Config> = { selector: '#e' };
      expect(normalizeUiConfig(config).ruler.enabled).toBe(false);
    });

    it('does not veto an explicit rulers: false, which the toggle can flip', () => {
      expect(vetoed({ rulers: false })).toBe(false);
    });

    it('vetoes only when the consumer forbade the surface', () => {
      expect(vetoed({ ui: { ruler: false } })).toBe(true);
      expect(vetoed({ ui: false })).toBe(true);
    });
  });

  describe('canonical options reach the surface that renders them', () => {
    const mountInstance = async (config: Partial<Config>) => {
      const { SuperDoc } = await import('../SuperDoc.js');
      const selector = document.createElement('div');
      document.body.append(selector);
      return new SuperDoc({ selector, telemetry: { enabled: false }, ...config });
    };

    const cleanup = (superdoc: SuperDoc) => {
      superdoc?.destroy?.();
      document.body.innerHTML = '';
    };

    describe('context menu items', () => {
      const section = (id: string) => ({ id, items: [{ id: `${id}-item`, label: id }] });
      const forwarded = (config: Partial<Config>) => normalizeUiConfig(config).contextMenu.options;

      it('carries canonical items on a real instance', async () => {
        const superdoc = await mountInstance({
          ui: { contextMenu: { openOnSlash: false, defaultItems: false, sections: [section('app')] } },
        });

        expect(superdoc.uiConfig.contextMenu.options.sections).toEqual([section('app')]);
        expect(superdoc.uiConfig.contextMenu.options.defaultItems).toBe(false);
        expect(superdoc.uiConfig.contextMenu.options.openOnSlash).toBe(false);
        cleanup(superdoc);
      });

      it('forwards resolved interaction policy to the v2 shell', () => {
        expect(SuperDocSource).toContain('interaction: proxy.$superdoc.interactionConfig');
      });

      it('normalizes deprecated fields from both legacy module locations', () => {
        expect(forwarded({ modules: { contextMenu: { customItems: [section('app')] } } })).toEqual({
          sections: [section('app')],
        });
        expect(forwarded({ modules: { slashMenu: { customItems: [section('app')] } } })).toEqual({
          sections: [section('app')],
        });
      });

      it('normalizes deprecated fields from the canonical UI location', () => {
        expect(
          forwarded({
            ui: { contextMenu: { customItems: [section('app')], includeDefaultItems: false } },
          }),
        ).toEqual({ sections: [section('app')], defaultItems: false });
      });

      it('lets canonical fields win over deprecated fields in one source', () => {
        expect(
          forwarded({
            ui: {
              contextMenu: {
                sections: [section('new')],
                customItems: [section('old')],
                defaultItems: true,
                includeDefaultItems: false,
              },
            },
          }),
        ).toEqual({ sections: [section('new')], defaultItems: true });
      });

      it('keeps canonical UI precedence during a partial field migration', () => {
        expect(
          forwarded({
            modules: { contextMenu: { sections: [section('old')], defaultItems: false } },
            ui: { contextMenu: { customItems: [section('new')], includeDefaultItems: true } },
          }),
        ).toEqual({ sections: [section('new')], defaultItems: true });
      });

      it('carries no items when the surface is off', () => {
        expect(forwarded({ ui: false, modules: { contextMenu: { customItems: [section('app')] } } })).toEqual({});
      });

      it('treats the boolean legacy forms as carrying no items', () => {
        // @ts-expect-error the boolean legacy form is outside the declared type and carries no items
        expect(forwarded({ modules: { contextMenu: true } })).toEqual({});
      });
    });

    describe('find and replace', () => {
      const findBarOpensOnRequest = async (config: Partial<Config>) => {
        const { superdoc } = await mountShell(config);
        Reflect.set(superdoc, 'activeEditor', { editorVersion: 2 });
        superdoc.emit('search:open');
        await import('../../components/popovers/FindReplacePopover.vue');
        await flushPromises();
        const opened = document.querySelector('[role="dialog"][aria-label="Find text"]') !== null;
        unmountShell(superdoc);
        return opened;
      };

      it('opens for the canonical switch alone', async () => {
        expect(await findBarOpensOnRequest({ ui: { search: true } })).toBe(true);
      });

      it('opens for the legacy switch alone', async () => {
        expect(await findBarOpensOnRequest({ modules: { surfaces: { findReplace: true } } })).toBe(true);
      });

      it('stays closed when unset, or when either spelling is turned off', async () => {
        for (const config of [
          {},
          { ui: { search: false }, modules: { surfaces: { findReplace: true } } },
          { ui: false, modules: { surfaces: { findReplace: true } } },
        ] satisfies Partial<Config>[]) {
          expect(await findBarOpensOnRequest(config)).toBe(false);
        }
      });

      it('carries options from either spelling, canonical winning', () => {
        const resolved = (config: Partial<Config>) => {
          const ui = normalizeUiConfig(config);
          return ui.search.enabled ? ui.search.options : false;
        };
        expect(resolved({ ui: { search: { replaceControls: false } } })).toEqual({ replaceEnabled: false });
        expect(resolved({ modules: { surfaces: { findReplace: { replaceEnabled: false } } } })).toEqual({
          replaceEnabled: false,
        });
        expect(
          resolved({
            modules: { surfaces: { findReplace: { replaceEnabled: false, includeDeletedText: true } } },
            ui: { search: { replaceEnabled: true } },
          }),
        ).toEqual({ replaceEnabled: true, includeDeletedText: true });
      });
    });

    describe('comment presentation', () => {
      const commentsLayoutFor = async (config: Partial<Config>, widths: ShellWidths) => {
        const { superdoc } = await mountShell(config, widths);
        await flushPromises();
        const layout = superdoc.getCommentsLayout();
        unmountShell(superdoc);
        return layout;
      };

      it('carries the canonical layout and responsive settings to the UI', async () => {
        expect(
          await commentsLayoutFor(
            { ui: { comments: { layout: 'auto', responsive: { target: '#workspace', breakpoint: 1200 } } } },
            { selector: 1300, workspace: 1180 },
          ),
        ).toStrictEqual({ requested: 'auto', effective: 'inline' });
      });

      it('combines responsive settings while each field is migrated independently', async () => {
        expect(
          await commentsLayoutFor(
            {
              modules: { comments: { compactMeasurementSelector: '#legacy-workspace' } },
              ui: { comments: { layout: 'auto', responsive: { breakpoint: 1200 } } },
            },
            { selector: 1300, 'legacy-workspace': 1180 },
          ),
        ).toStrictEqual({ requested: 'auto', effective: 'inline' });

        expect(
          await commentsLayoutFor(
            {
              modules: { comments: { compactBreakpointPx: 960 } },
              ui: { comments: { layout: 'auto', responsive: { target: '#workspace' } } },
            },
            { selector: 900, workspace: 1000 },
          ),
        ).toStrictEqual({ requested: 'auto', effective: 'sidebar' });
      });

      it('prefers canonical responsive settings when both spellings set the same field', async () => {
        expect(
          await commentsLayoutFor(
            {
              modules: {
                comments: {
                  compactMeasurementSelector: '#legacy-workspace',
                  compactBreakpointPx: 960,
                },
              },
              ui: { comments: { layout: 'auto', responsive: { target: '#workspace', breakpoint: 1200 } } },
            },
            { selector: 1300, workspace: 1180, 'legacy-workspace': 1250 },
          ),
        ).toStrictEqual({ requested: 'auto', effective: 'inline' });
      });

      it('shows sidebar threads inline below the reflow floor', async () => {
        expect(await commentsLayoutFor({ ui: { comments: { layout: 'sidebar' } } }, { selector: 663 })).toStrictEqual({
          requested: 'sidebar',
          effective: 'inline',
        });
        expect(await commentsLayoutFor({}, { selector: 320 })).toStrictEqual({
          requested: 'sidebar',
          effective: 'inline',
        });
        expect(await commentsLayoutFor({ ui: { comments: { layout: 'sidebar' } } }, { selector: 664 })).toStrictEqual({
          requested: 'sidebar',
          effective: 'sidebar',
        });
      });

      it('validates the canonical spelling the same way the legacy block is validated', async () => {
        expect(
          // @ts-expect-error 'bogus' is not a CommentsLayout and the normalizer drops it
          await commentsLayoutFor({ ui: { comments: { layout: 'bogus' } } }, { selector: 1300 }),
        ).toStrictEqual({ requested: 'sidebar', effective: 'sidebar' });

        const bad = normalizeUiConfig({ ui: { comments: { responsive: { breakpoint: -1 } } } });
        expect(bad.comments.options).toEqual({});
      });

      it('never lets a ui-bucket policy value outrank the resolved policy', async () => {
        const permissionResolver = () => true;
        const superdoc = await mountInstance({
          interaction: { comments: { readOnly: false, allowResolve: true } },
          ui: {
            comments: {
              layout: 'auto',
              // @ts-expect-error readOnly is policy, not presentation, and the normalizer strips it
              readOnly: true,
              // @ts-expect-error allowResolve is policy, not presentation, and the normalizer strips it
              allowResolve: false,
              // @ts-expect-error permissionResolver is policy, not presentation, and the normalizer strips it
              permissionResolver,
            },
          },
        });

        expect(superdoc.uiConfig.comments.options).toEqual({ layout: 'auto' });

        const commentsBlock = superdoc.config.modules.comments;
        expect(commentsBlock).toMatchObject({ readOnly: false, allowResolve: true });
        expect(commentsBlock).not.toHaveProperty('permissionResolver');
        cleanup(superdoc);
      });

      it('carries nothing when built-in comments are off', () => {
        expect(
          normalizeUiConfig({ ui: false, modules: { comments: { displayMode: 'auto' } } }).comments.options,
        ).toEqual({});
      });
    });

    describe('content controls', () => {
      const chrome = (config: Partial<Config>) => normalizeUiConfig(config).contentControls.options.chrome;

      it('draws the default chrome when nobody expressed an opinion', () => {
        expect(chrome({ selector: '#e' })).toBeUndefined();
      });

      it('forces chrome off rather than passing undefined when the surface is off', () => {
        expect(chrome({ ui: false })).toBe('none');
        expect(chrome({ ui: { contentControls: false } })).toBe('none');
        expect(chrome({ modules: { contentControls: { chrome: 'none' } } })).toBe('none');
      });

      it('carries a canonical chrome style through to the reader', async () => {
        expect(chrome({ ui: { contentControls: { chrome: 'default' } } })).toBe('default');

        const superdoc = await mountInstance({ ui: { contentControls: { chrome: 'default' } } });
        expect(superdoc.uiConfig.contentControls.options.chrome).toBe('default');
        cleanup(superdoc);
      });

      it('does not let a leftover legacy none win over an explicit opt-in', () => {
        expect(
          chrome({ ui: { contentControls: true }, modules: { contentControls: { chrome: 'none' } } }),
        ).toBeUndefined();
      });

      it('still honors a legacy chrome style the profile did not veto', () => {
        expect(chrome({ modules: { contentControls: { chrome: 'default' } } })).toBe('default');
      });
    });

    describe('ruler', () => {
      it('shows the ruler for the canonical switch alone', async () => {
        const superdoc = await mountInstance({ ui: { ruler: true } });
        expect(superdoc.config.rulers).toBe(true);
        cleanup(superdoc);
      });

      it('shows the ruler when only a canonical container is given', async () => {
        const superdoc = await mountInstance({ ui: { ruler: { container: '#ruler' } } });
        expect(superdoc.config.rulers).toBe(true);
        expect(superdoc.uiConfig.ruler.container).toBe('#ruler');
        cleanup(superdoc);
      });

      it('still honors the legacy flag, and lets the canonical veto win', async () => {
        const legacy = await mountInstance({ rulers: true });
        expect(legacy.config.rulers).toBe(true);
        cleanup(legacy);

        const vetoed = await mountInstance({ ui: { ruler: false }, rulers: true });
        expect(vetoed.config.rulers).toBe(false);
        expect(vetoed.uiConfig.ruler.container).toBe(null);
        cleanup(vetoed);
      });

      it('resolves the canonical container over the legacy alias', () => {
        expect(
          normalizeUiConfig({ ui: { ruler: { container: '#new' } }, rulerContainer: '#old' }).ruler.container,
        ).toBe('#new');
        expect(normalizeUiConfig({ rulerContainer: '#old' }).ruler.container).toBe('#old');
      });
    });
  });
});
