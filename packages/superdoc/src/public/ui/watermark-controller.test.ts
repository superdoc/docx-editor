import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import { SurfaceManager } from '../../core/surface-manager.js';
import SurfaceHost from '../../components/surfaces/SurfaceHost.vue';
import { createWatermarkSurfaceRuntime } from '../../components/surfaces/watermark-surface-runtime.js';
import { createWatermarkController } from './watermark-controller.js';
import { recordSurfaceText } from '../../test-support/surface-text.js';
import { loadSuperDocI18n } from '../../core/i18n/create-i18n.js';
import { TRANSLATED_LOCALES } from '../../test-support/bundled-locales.js';

const section = {
  address: { kind: 'section', sectionId: 'section-0' },
  index: 0,
  range: { startParagraphIndex: 0, endParagraphIndex: 0 },
};
function harness(container?: HTMLElement, i18n?) {
  const listeners = new Set<(event: { type: string }) => void>();
  const watermarks = {
    list: vi.fn(async () => ({ evaluatedRevision: '4', items: [], total: 0 })),
    apply: vi.fn(async (_input, options) => ({
      success: true,
      watermarks: [],
      affectedSlots: [
        { kind: 'headerFooterSlot', section: section.address, headerFooterKind: 'header', variant: 'default' },
      ],
      preservedSlots: [],
      evaluatedRevision: options.dryRun ? '4' : '5',
    })),
  };
  const editor = {
    doc: { watermarks, sections: { list: async () => ({ items: [section], total: 1 }) } },
    host: {
      watermarkPreview: vi.fn(async () => ({ url: 'data:image/svg+xml,preview', width: 612, height: 792 })),
      events: {
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    },
  };
  const announce = vi.fn();
  const manager = new SurfaceManager({ getModuleConfig: () => undefined });
  const controller = createWatermarkController({
    announce,
    getEditor: () => editor,
    getMode: () => 'editing',
    getFonts: () => [],
    getContainer: () => container ?? null,
    ...(i18n ? { getStrings: () => i18n } : {}),
    openSurface: (request) => manager.open(request),
    createSurfaceRuntime: createWatermarkSurfaceRuntime,
  });
  const model = () => manager.activeDialog.value?.props?.model;
  return { controller, manager, model, editor, watermarks, listeners, announce };
}
async function openText(h) {
  expect(h.controller.open()).toEqual({ ok: true });
  await vi.waitFor(() => expect(h.model().getSnapshot().phase).toBe('editing'));
  h.model().patchDraft({ kind: 'text', text: 'CONFIDENTIAL' });
  await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
}

function scopeItem(id, variant, watermark = { kind: 'text', text: id }) {
  return {
    watermarkId: id,
    owner: { refId: id, partPath: `/word/${id}.xml` },
    effectiveIn: [{ kind: 'headerFooterSlot', section: section.address, headerFooterKind: 'header', variant }],
    watermark,
  };
}

async function openDefaultScope(h, items) {
  h.watermarks.list.mockResolvedValue({ evaluatedRevision: '4', items, total: items.length });
  h.controller.open();
  await vi.waitFor(() => expect(h.model().getSnapshot().phase).toBe('editing'));
  h.model().setScope(null, 'default');
  await vi.waitFor(() => expect(h.model().getSnapshot().phase).toBe('editing'));
}

describe('watermark dialog workflow', () => {
  it('summarizes large impacts while retaining every affected location for review', async () => {
    const h = harness();
    const affectedSlots = Array.from({ length: 20 }, (_, index) => ({
      kind: 'headerFooterSlot',
      section: { kind: 'section', sectionId: `section-${index}` },
      headerFooterKind: 'header',
      variant: 'default',
    }));
    h.editor.doc.sections.list = async () => ({
      items: affectedSlots.map((slot, index) => ({ ...section, address: slot.section, index })),
      total: 20,
    });
    h.watermarks.apply.mockResolvedValue({
      success: true,
      watermarks: [],
      affectedSlots,
      preservedSlots: [],
      evaluatedRevision: '4',
    });
    await openText(h);
    expect(h.model().getSnapshot().impact).toBe('Changes: 20 page locations. Other locations stay as they are.');
    expect(h.model().getSnapshot().impactDetails).toHaveLength(20);
    expect(h.model().getSnapshot().impactDetails[19]).toBe('Section 20, default pages');
    h.controller.destroy();
  });
  it('reconciles a removal draft with the sole owner in a newly selected scope', async () => {
    const h = harness();
    await openDefaultScope(h, [scopeItem('default-mark', 'default'), scopeItem('first-mark', 'first')]);
    h.model().patchDraft({ kind: 'none' });
    await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
    h.model().setScope(null, 'first');
    await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
    expect(h.model().getSnapshot()).toMatchObject({
      selectedIds: ['first-mark'],
      dirty: true,
      draft: { kind: 'none' },
    });
    expect(h.watermarks.apply.mock.lastCall?.[0]).toMatchObject({
      action: 'remove',
      watermarkIds: ['first-mark'],
      target: { slots: [expect.objectContaining({ variant: 'first' })] },
    });
    h.controller.destroy();
  });

  it('requires explicit selection when a removal scope contains several owners', async () => {
    const h = harness();
    await openDefaultScope(h, [
      scopeItem('default-mark', 'default'),
      scopeItem('first-a', 'first'),
      scopeItem('first-b', 'first'),
    ]);
    h.model().patchDraft({ kind: 'none' });
    h.model().setScope(null, 'first');
    await vi.waitFor(() => expect(h.model().getSnapshot().phase).toBe('editing'));
    expect(h.model().getSnapshot()).toMatchObject({ selectedIds: [], canApply: false, draft: { kind: 'none' } });
    h.controller.destroy();
  });

  it.each([
    [{ kind: 'text', text: 'ORIGINAL' }, { text: 'DRAFT CHANGE' }],
    [{ kind: 'picture', mediaPartPath: 'word/media/image1.png', contentType: 'image/png' }, { transparency: 65 }],
  ])(
    'retains a dirty content draft when its original owner leaves the selected scope: %j',
    async (watermark, patch) => {
      const h = harness();
      await openDefaultScope(h, [scopeItem('default-mark', 'default', watermark), scopeItem('first-mark', 'first')]);
      h.model().patchDraft(patch);
      const draft = h.model().getSnapshot().draft;
      h.model().setScope(null, 'first');
      await vi.waitFor(() => expect(h.model().getSnapshot().phase).toBe('editing'));
      expect(h.model().getSnapshot()).toMatchObject({ selectedIds: [], dirty: true, draft });
      h.controller.destroy();
    },
  );

  it('keeps drafts local and releases the dialog and subscriptions on cancel', async () => {
    const h = harness();
    await openText(h);
    h.controller.close();
    expect(h.manager.activeDialog.value).toBeNull();
    expect(h.watermarks.apply.mock.calls.every(([, options]) => options.dryRun === true)).toBe(true);
    expect(h.listeners.size).toBe(0);
  });

  it('retains a dirty draft and blocks apply after a remote mutation', async () => {
    const h = harness();
    await openText(h);
    h.listeners.forEach((listener) => listener({ type: 'collaboration:remote-changed' }));
    expect(h.model().getSnapshot()).toMatchObject({ stale: true, canApply: false, draft: { text: 'CONFIDENTIAL' } });
    await h.model().apply();
    expect(h.watermarks.apply.mock.calls.every(([, options]) => options.dryRun === true)).toBe(true);
    h.controller.destroy();
  });

  it('keeps the draft visible when the commit loses a revision race', async () => {
    const h = harness();
    await openText(h);
    h.watermarks.apply.mockResolvedValueOnce({
      success: false,
      failure: { code: 'REVISION_MISMATCH', message: 'stale' },
    });
    await h.model().apply();
    expect(h.model().getSnapshot()).toMatchObject({ stale: true, draft: { text: 'CONFIDENTIAL' }, canApply: false });
    expect(h.watermarks.apply.mock.lastCall?.[1]).toEqual({ expectedRevision: '4' });
    h.controller.destroy();
  });

  it.each(['exception', 'revision mismatch'])(
    'keeps the dialog draft after a commit %s and permits reload',
    async (failure) => {
      const h = harness();
      const host = mount(SurfaceHost, {
        global: { provide: { surfaceManager: h.manager }, stubs: { teleport: true } },
      });
      try {
        await openText(h);
        await flushPromises();
        const text = host.get('[aria-label="Watermark text"]');
        await text.setValue('PRIVATE');
        await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
        if (failure === 'exception') h.watermarks.apply.mockRejectedValueOnce(new Error('The commit failed.'));
        else {
          h.watermarks.apply.mockResolvedValueOnce({
            success: false,
            failure: { code: 'REVISION_MISMATCH', message: 'The document changed.' },
          });
        }

        await host.get('form').trigger('submit');
        await flushPromises();

        expect(host.find('[role="dialog"]').exists()).toBe(true);
        expect(host.get('[aria-label="Watermark text"]').element.value).toBe('PRIVATE');
        expect(host.get('[role="alert"]').text()).toContain(
          failure === 'exception' ? 'The watermark could not be updated. Try again.' : 'The document changed',
        );
        expect(host.text()).not.toContain('The commit failed.');
        expect(host.get('button[type="submit"]').attributes('disabled')).toBeDefined();
        expect(h.watermarks.apply.mock.calls.filter(([, options]) => !options.dryRun)).toHaveLength(1);

        await host
          .findAll('button')
          .find((button) => button.text() === 'Review latest state')!
          .trigger('click');
        await flushPromises();

        expect(h.watermarks.list).toHaveBeenCalledTimes(2);
        expect(host.find('[role="alert"]').exists()).toBe(false);
        expect(host.find('[role="dialog"]').exists()).toBe(true);
      } finally {
        h.controller.destroy();
        host.unmount();
      }
    },
  );

  it('submits at most once and closing during apply does not pretend to cancel the commit', async () => {
    const h = harness();
    await openText(h);
    let finish;
    h.watermarks.apply.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const model = h.model();
    const first = model.apply();
    await model.apply();
    expect(model.getSnapshot().phase).toBe('applying');
    h.controller.close();
    finish({ success: true, evaluatedRevision: '5', affectedSlots: [], watermarks: [] });
    await first;
    expect(h.watermarks.apply.mock.calls.filter(([, options]) => !options.dryRun)).toHaveLength(1);
    expect(h.manager.activeDialog.value).toBeNull();
    expect(h.announce).toHaveBeenLastCalledWith('Watermark updated.');
  });

  it('never enables apply when preview fails', async () => {
    const h = harness();
    const previewError = new Error('The image cannot be previewed.');
    h.editor.host.watermarkPreview.mockRejectedValue(previewError);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      h.controller.open();
      await vi.waitFor(() => expect(h.model().getSnapshot().phase).toBe('editing'));
      h.model().patchDraft({ kind: 'text' });
      await vi.waitFor(() =>
        expect(h.model().getSnapshot().error).toBe('The watermark could not be updated. Try again.'),
      );
      expect(h.model().getSnapshot().canApply).toBe(false);
      expect(warn).toHaveBeenCalledWith('[SuperDoc] Watermark operation failed.', previewError);
    } finally {
      warn.mockRestore();
      h.controller.destroy();
    }
  });

  it('does not resurrect a closed dialog when its initial read finishes late', async () => {
    const h = harness();
    let finish;
    h.watermarks.list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    h.controller.open();
    h.controller.close();
    finish({ evaluatedRevision: '4', items: [], total: 0 });
    await Promise.resolve();
    expect(h.manager.activeDialog.value).toBeNull();
    expect(h.editor.host.watermarkPreview).not.toHaveBeenCalled();
    h.controller.destroy();
  });

  it('keeps separate editor instances and their cancellation independent', async () => {
    const first = harness();
    const second = harness();
    await openText(first);
    await openText(second);
    first.controller.close();
    expect(second.model().getSnapshot()).toMatchObject({ draft: { text: 'CONFIDENTIAL' }, canApply: true });
    await second.model().apply();
    expect(first.watermarks.apply.mock.calls.every(([, options]) => options.dryRun)).toBe(true);
    expect(second.watermarks.apply.mock.calls.filter(([, options]) => !options.dryRun)).toHaveLength(1);
    first.controller.destroy();
    second.controller.destroy();
  });
});

describe('watermark dialog supplied by the host', () => {
  function controllerWith(
    createSurfaceRuntime: Parameters<typeof createWatermarkController>[0]['createSurfaceRuntime'],
    editor: ReturnType<typeof harness>['editor'] | null = harness().editor,
  ) {
    const openSurface = vi.fn(() => ({ id: 'watermark', result: new Promise(() => {}), close: vi.fn() }));
    const controller = createWatermarkController({
      getEditor: () => editor,
      getMode: () => 'editing',
      getFonts: () => [],
      openSurface: openSurface as never,
      createSurfaceRuntime,
    });
    return { controller, openSurface };
  }

  it('renders the component the host supplies and releases it on destroy', () => {
    const runtime = {
      component: { name: 'HostWatermarkDialog' },
      captureFocusReturn: vi.fn(() => async () => {}),
      mount: vi.fn(),
      announce: vi.fn(),
      destroy: vi.fn(),
    };
    const create = vi.fn(() => runtime);
    const { controller, openSurface } = controllerWith(create);

    expect(controller.open()).toEqual({ ok: true });
    expect(runtime.mount).toHaveBeenCalledOnce();
    expect(openSurface).toHaveBeenCalledWith(expect.objectContaining({ mode: 'dialog', component: runtime.component }));
    controller.destroy();
    expect(runtime.destroy).toHaveBeenCalledOnce();
  });

  it('reports the operation unavailable without opening a surface when the host supplies no dialog', () => {
    const { controller, openSurface } = controllerWith(null);

    expect(controller.open()).toEqual({ ok: false, reason: 'operation-unavailable' });
    expect(openSurface).not.toHaveBeenCalled();
    expect(() => controller.destroy()).not.toThrow();
  });

  it('still reports not-ready first when there is no editor yet', () => {
    const { controller, openSurface } = controllerWith(null, null);

    expect(controller.open()).toEqual({ ok: false, reason: 'not-ready' });
    expect(openSurface).not.toHaveBeenCalled();
  });
});

describe('watermark toolbar focus return', () => {
  const cleanup: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    document.body.innerHTML = '';
  });

  function toolbarButton(container: HTMLElement, name: string) {
    container.innerHTML = `<div data-sd-part="toolbar"><div data-sd-part="toolbar-item" tabindex="0" role="button"><span data-item="btn-${name}"></span></div></div>`;
    const button = container.querySelector<HTMLElement>('[data-sd-part="toolbar-item"]')!;
    vi.spyOn(button, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 32, 32)] as unknown as DOMRectList);
    return button;
  }

  async function openFromToolbar(name = 'watermark') {
    const container = document.createElement('div');
    const editor = document.createElement('div');
    document.body.append(container, editor);
    const opener = toolbarButton(container, name);
    const h = harness(editor);
    const host = mount(SurfaceHost, {
      attachTo: editor,
      global: { provide: { surfaceManager: h.manager }, stubs: { teleport: true } },
    });
    cleanup.push(
      () => host.unmount(),
      () => h.controller.destroy(),
    );
    opener.focus();
    expect(h.controller.open()).toEqual({ ok: true });
    await nextTick();
    await nextTick();
    expect(host.get('[role="dialog"]').element.contains(document.activeElement)).toBe(true);
    return { h, host, container, opener };
  }

  it.each([
    ['watermark', 'watermark'],
    ['watermark', 'overflow'],
    ['overflow', 'watermark'],
    ['overflow', 'overflow'],
  ])('restores the current %s entry after it is rebuilt as %s', async (before, after) => {
    const unrelated = document.createElement('div');
    document.body.append(unrelated);
    toolbarButton(unrelated, after);
    const { h, container, opener } = await openFromToolbar(before);
    const replacement = toolbarButton(container, after);
    expect(opener.isConnected).toBe(false);
    h.controller.close();
    await flushPromises();
    expect(document.activeElement).toBe(replacement);
  });

  it('does not move intentional focus outside the closed dialog', async () => {
    const { h, container } = await openFromToolbar();
    const replacement = toolbarButton(container, 'watermark');
    const other = document.createElement('button');
    document.body.append(other);
    h.controller.close();
    other.focus();
    await flushPromises();
    expect(document.activeElement).toBe(other);
    expect(document.activeElement).not.toBe(replacement);
  });

  it('does not restore an older dialog after a new one opens', async () => {
    const { h, host, container } = await openFromToolbar();
    toolbarButton(container, 'watermark');
    h.controller.close();
    expect(h.controller.open()).toEqual({ ok: true });
    await flushPromises();
    expect(host.get('[role="dialog"]').element.contains(document.activeElement)).toBe(true);
  });

  it.each(['destroyed', 'removed'])('does not restore focus when its owner is %s', async (reason) => {
    const { h, container } = await openFromToolbar();
    const replacement = toolbarButton(container, 'watermark');
    if (reason === 'destroyed') h.controller.destroy();
    else {
      container.remove();
      h.controller.close();
    }
    await flushPromises();
    expect(document.activeElement).not.toBe(replacement);
  });
});

describe('watermark dialog locale', () => {
  const cleanup: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    document.body.innerHTML = '';
  });

  async function openDialog(i18n) {
    const editorElement = document.createElement('div');
    document.body.append(editorElement);
    const h = harness(editorElement, i18n);
    const host = mount(SurfaceHost, {
      attachTo: editorElement,
      global: { provide: { surfaceManager: h.manager }, stubs: { teleport: true } },
    });
    cleanup.push(
      () => host.unmount(),
      () => h.controller.destroy(),
    );
    expect(h.controller.open()).toEqual({ ok: true });
    await vi.waitFor(() => expect(h.model().getSnapshot().phase).toBe('editing'));
    await nextTick();
    return { h, host };
  }

  async function applyPreset(i18n, label) {
    const { h, host } = await openDialog(i18n);
    await host.get('input[type="radio"][value="text"]').setValue();
    const preset = host.findAll('.sd-watermark__presets button').find((button) => button.text() === label);
    expect(preset, label).toBeDefined();
    await preset.trigger('click');
    await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
    await h.model().apply();
    const committed = h.watermarks.apply.mock.calls.filter(([, options]) => !options.dryRun);
    expect(committed).toHaveLength(1);
    return { h, host, input: committed[0][0] };
  }

  it.each([
    { name: 'en', load: async () => undefined },
    ...TRANSLATED_LOCALES.map((locale) => ({ name: locale, load: () => loadSuperDocI18n({ locale }) })),
  ])('records the dialog, its sections, impact and announcement in $name', async ({ name, load }) => {
    const { h, host } = await openDialog(await load());
    const ariaLabel = h.manager.activeDialog.value?.request.ariaLabel ?? '(closed)';
    const sections = JSON.stringify(h.model().getSnapshot().sections);
    const opened = recordSurfaceText(host.element);
    await host.get('input[type="radio"][value="text"]').setValue();
    const textWatermark = recordSurfaceText(host.element);
    h.model().patchDraft({ kind: 'text', text: 'PRIVADO' });
    await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
    const impact = h.model().getSnapshot().impact;
    await h.model().apply();
    const recording = [
      `dialog aria-label: ${ariaLabel}`,
      `sections: ${sections}`,
      `impact after typing PRIVADO: ${impact}`,
      `announcement after apply: ${h.announce.mock.calls.at(-1)?.[0] ?? '(none)'}`,
      '',
      '--- opened',
      opened,
      '--- text watermark chosen',
      textWatermark,
    ].join('\n');
    await expect(recording).toMatchFileSnapshot(`./__snapshots__/watermark-dialog/${name}.txt`);
  });

  it('inserts the viewer language preset text, which every collaborator then reads unchanged', async () => {
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    const english = await applyPreset(undefined, 'CONFIDENTIAL');
    const brazilian = await applyPreset(portuguese, 'CONFIDENCIAL');
    expect(english.input.watermark.text).toBe('CONFIDENTIAL');
    expect(brazilian.input.watermark.text).toBe('CONFIDENCIAL');

    const inserted = [scopeItem('header-default', 'default', brazilian.input.watermark)];
    const brazilianReader = harness(undefined, portuguese);
    const englishReader = harness(undefined, undefined);
    cleanup.push(
      () => brazilianReader.controller.destroy(),
      () => englishReader.controller.destroy(),
    );
    await openDefaultScope(brazilianReader, inserted);
    await openDefaultScope(englishReader, inserted);
    expect(englishReader.model().getSnapshot().draft.text).toBe('CONFIDENCIAL');
    expect(englishReader.model().getSnapshot().draft).toEqual(brazilianReader.model().getSnapshot().draft);
  });

  it('inserts a preset text replaced through translations, as the button shows it', async () => {
    const custom = await loadSuperDocI18n({
      locale: 'pt-BR',
      translations: { 'pt-BR': { 'watermark.presetConfidential': 'CONFIDENCIAL - USO INTERNO' } },
    });
    const { input } = await applyPreset(custom, 'CONFIDENCIAL - USO INTERNO');
    expect(input.watermark.text).toBe('CONFIDENCIAL - USO INTERNO');
  });

  it('names the dialog from its translated heading and tags the announcement region', async () => {
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    const { h, host } = await openDialog(portuguese);
    const dialog = host.get('[role="dialog"]');
    const heading = host.get('.sd-watermark h2');
    expect(dialog.attributes('aria-labelledby')).toBe(heading.attributes('id'));
    expect(heading.element.closest('[lang]')?.getAttribute('lang')).toBe('pt-BR');
    h.model().patchDraft({ kind: 'text', text: 'PRIVADO' });
    await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
    await h.model().apply();
    const region = document.querySelector('[role="status"][aria-atomic="true"]');
    expect(region?.textContent).toBe("Marca d'água atualizada.");
    expect(region?.getAttribute('lang')).toBe('pt-BR');
  });

  describe('when the Document API fails', () => {
    const detail = 'adapter: header part /word/header1.xml is locked';
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('shows a translated message instead of the failure message and keeps the failure in the console', async () => {
      const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
      const { h, host } = await openDialog(portuguese);
      h.model().patchDraft({ kind: 'text', text: 'PRIVADO' });
      await vi.waitFor(() => expect(h.model().getSnapshot().canApply).toBe(true));
      const failure = { code: 'CAPABILITY_UNAVAILABLE', message: detail };
      h.watermarks.apply.mockResolvedValueOnce({ success: false, failure });

      await h.model().apply();
      await flushPromises();

      expect(host.get('[role="alert"] p').text()).toBe("Não foi possível atualizar a marca d'água.");
      expect(document.body.textContent).not.toContain(detail);
      expect(warn).toHaveBeenCalledWith('[SuperDoc] Watermark change was rejected.', failure);
    });

    it('announces a translated failure when a commit throws after the dialog closed', async () => {
      const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
      const h = harness(undefined, portuguese);
      await openText(h);
      let fail: (error: Error) => void = () => {};
      h.watermarks.apply.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      );
      const applied = h.model().apply();
      h.controller.close();
      const error = new Error(detail);
      fail(error);
      await applied;

      expect(h.announce).toHaveBeenLastCalledWith("Não foi possível atualizar a marca d'água. Tente novamente.");
      expect(h.announce).not.toHaveBeenCalledWith(detail);
      expect(warn).toHaveBeenCalledWith('[SuperDoc] Watermark operation failed.', error);
      h.controller.destroy();
    });
  });

  it('keeps an invalid draft out of preview when its message is overridden to empty text', async () => {
    const blankMessage = await loadSuperDocI18n({
      locale: 'pt-BR',
      translations: { 'pt-BR': { 'watermark.errorEnterText': '' } },
    });
    const { h } = await openDialog(blankMessage);
    h.model().patchDraft({ kind: 'text', text: '' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(h.model().getSnapshot()).toMatchObject({ phase: 'editing', canApply: false, error: '' });
    expect(h.editor.host.watermarkPreview).not.toHaveBeenCalledWith(
      expect.objectContaining({ watermark: expect.objectContaining({ text: '' }) }),
    );
  });
});
