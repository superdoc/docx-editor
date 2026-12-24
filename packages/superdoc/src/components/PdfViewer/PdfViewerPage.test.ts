import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { mount, flushPromises } from '@vue/test-utils';
import PdfViewerPage from './PdfViewerPage.vue';

const makePdfjsPage = (overrides = {}) => {
  const renderTaskPromise = Promise.resolve();
  return {
    getViewport: vi.fn(({ scale }) => ({ width: 800 * scale, height: 1000 * scale })),
    render: vi.fn(() => ({ promise: renderTaskPromise, cancel: vi.fn() })),
    getTextContent: vi.fn(async () => ({ items: [] })),
    cleanup: vi.fn(),
    ...overrides,
  };
};

const makePage = (overrides = {}) => ({
  pageId: 'p-1',
  documentId: 'doc-1',
  pageNumber: 1,
  pdfjsPage: makePdfjsPage(),
  ...overrides,
});

const mountPage = (propsOverrides = {}) => {
  const page = propsOverrides.page ?? makePage();
  return mount(PdfViewerPage, {
    props: {
      config: { pdfLib: {} },
      page,
      pages: [page],
      scale: 1,
      ...propsOverrides,
    },
    attachTo: document.body,
  });
};

describe('PdfViewerPage.vue', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      clearRect: vi.fn(),
    }));
  });

  it('renders a page wrapper with the correct data attributes', () => {
    const page = makePage({ pageId: 'p-3', pageNumber: 3 });
    const wrapper = mountPage({ page, pages: [makePage({ pageId: 'p-1' }), makePage({ pageId: 'p-2' }), page] });
    const el = wrapper.find('.sd-pdf-viewer-page');
    expect(el.attributes('data-page-id')).toBe('p-3');
    expect(el.attributes('data-page-number')).toBe('3');
  });

  it('calls getViewport with the expected scale on mount', () => {
    const page = makePage();
    mountPage({ page });
    expect(page.pdfjsPage.getViewport).toHaveBeenCalled();
  });

  it('emits page-rendered after render resolves', async () => {
    const page = makePage();
    const wrapper = mountPage({ page });
    await flushPromises();
    const events = wrapper.emitted('page-rendered');
    expect(events).toBeTruthy();
    const payload = events[0][0];
    expect(payload.documentId).toBe('doc-1');
    expect(payload.pageNumber).toBe(1);
    expect(payload.pageIndex).toBe(0);
    expect(page.pdfjsPage.render).toHaveBeenCalled();
  });

  it('emits page-error when render rejects', async () => {
    const page = makePage({
      pdfjsPage: makePdfjsPage({
        render: vi.fn(() => ({
          promise: Promise.reject(new Error('render failed')),
          cancel: vi.fn(),
        })),
      }),
    });
    const wrapper = mountPage({ page });
    await flushPromises();
    expect(wrapper.emitted('page-error')).toBeTruthy();
  });

  it('does not render text layer when hasTextLayer is false', async () => {
    const page = makePage();
    const wrapper = mountPage({ page, hasTextLayer: false });
    await flushPromises();
    expect(wrapper.find('.sd-pdf-viewer-page__text-layer').exists()).toBe(false);
    expect(page.pdfjsPage.getTextContent).not.toHaveBeenCalled();
  });

  it('renders text layer node when hasTextLayer is true', async () => {
    const render = vi.fn(async () => {});
    class TextLayer {
      render = render;
    }
    const page = makePage();
    const wrapper = mountPage({
      page,
      hasTextLayer: true,
      config: { pdfLib: { TextLayer } },
    });
    await flushPromises();
    expect(wrapper.find('.sd-pdf-viewer-page__text-layer').exists()).toBe(true);
    expect(render).toHaveBeenCalled();
    expect(page.pdfjsPage.getTextContent).toHaveBeenCalled();
  });

  it('keeps the selected text in the page as zoom changes', async () => {
    class TextLayer {
      constructor(private options: { container: HTMLElement; viewport: { width: number } }) {}

      async render() {
        this.options.container.append('Page title');
        this.update(this.options);
      }

      update({ viewport }: { viewport: { width: number } }) {
        this.options.container.style.width = `${viewport.width}px`;
      }
    }
    const wrapper = mountPage({ hasTextLayer: true, config: { pdfLib: { TextLayer } } });
    const selection = window.getSelection();
    try {
      await flushPromises();
      wrapper.element.focus();
      const layer = '.sd-pdf-viewer-page__text-layer';
      const text = wrapper.get(layer).element.firstChild;
      if (!selection || !text) throw new Error('Expected selectable PDF text');
      const range = document.createRange();
      range.setStart(text, 5);
      range.setEnd(text, 10);
      selection.removeAllRanges();
      selection.addRange(range);
      expect(selection.toString()).toBe('title');

      await wrapper.setProps({ scale: 1.5 });
      await flushPromises();
      expect(wrapper.get(layer).element.contains(selection.anchorNode)).toBe(true);
      expect(selection.toString()).toBe('title');
      expect(wrapper.get<HTMLDivElement>(layer).element.style.width).toBe('1600px');
      expect(wrapper.attributes('aria-busy')).toBe('false');
      expect(wrapper.emitted('text-layer-rendered')).toHaveLength(2);
      expect(document.activeElement).toBe(wrapper.element);

      selection.removeAllRanges();
      await wrapper.setProps({ scale: 1 });
      await flushPromises();
      expect(selection.rangeCount).toBe(0);
    } finally {
      selection?.removeAllRanges();
      wrapper.unmount();
    }
  });

  it.each(['painting', 'reading', 'rendering'])(
    'keeps only the latest selectable text when zoom changes while %s',
    async (stage) => {
      const pending = Promise.withResolvers<void>();
      const page = makePage();
      if (stage === 'painting') {
        page.pdfjsPage.render.mockReturnValueOnce({ promise: pending.promise, cancel: vi.fn() });
      }
      if (stage === 'reading') {
        page.pdfjsPage.getTextContent.mockImplementationOnce(async () => {
          await pending.promise;
          return { items: [] };
        });
      }
      let holdRender = stage === 'rendering';
      class TextLayer {
        constructor(private options: { container: HTMLElement; viewport: { width: number } }) {}

        async render() {
          if (holdRender) {
            holdRender = false;
            await pending.promise;
          }
          this.options.container.style.width = `${this.options.viewport.width}px`;
          this.options.container.append('Read once');
        }
      }
      const wrapper = mountPage({ page, hasTextLayer: true, config: { pdfLib: { TextLayer } } });
      try {
        await flushPromises();
        wrapper.element.focus();
        expect(wrapper.attributes('aria-busy')).toBe('true');
        await wrapper.setProps({ scale: 1.5 });
        await flushPromises();
        const layer = '.sd-pdf-viewer-page__text-layer';
        expect(wrapper.get(layer).text()).toBe(stage === 'painting' ? '' : 'Read once');
        expect(wrapper.attributes('aria-busy')).toBe(stage === 'painting' ? 'true' : 'false');
        pending.resolve();
        await flushPromises();
        expect(wrapper.get(layer).text()).toBe('Read once');
        expect(wrapper.get<HTMLDivElement>(layer).element.style.width).toBe('1600px');
        expect(wrapper.emitted('text-layer-rendered')).toHaveLength(1);
        expect(wrapper.attributes('aria-busy')).toBe('false');
        expect(document.activeElement).toBe(wrapper.element);
      } finally {
        pending.resolve();
        wrapper.unmount();
      }
    },
  );

  it('keeps the page busy for the current zoom and ignores an older text failure', async () => {
    const stale = Promise.withResolvers<{ items: [] }>();
    const current = Promise.withResolvers<{ items: [] }>();
    const page = makePage();
    class TextLayer {
      render = vi.fn(async () => {});
    }
    const wrapper = mountPage({ page, hasTextLayer: true, config: { pdfLib: { TextLayer } } });
    try {
      await flushPromises();
      expect(wrapper.attributes('aria-busy')).toBe('false');
      page.pdfjsPage.getTextContent.mockReturnValueOnce(stale.promise).mockReturnValueOnce(current.promise);
      await wrapper.setProps({ scale: 2 });
      await wrapper.setProps({ scale: 3 });
      stale.reject(new Error('obsolete zoom'));
      await flushPromises();
      expect(wrapper.emitted('text-layer-error')).toBeUndefined();
      expect(wrapper.attributes('aria-busy')).toBe('true');
      expect(wrapper.find('.sd-pdf-viewer-page__loading').exists()).toBe(false);
      current.resolve({ items: [] });
      await flushPromises();
      expect(wrapper.attributes('aria-busy')).toBe('false');
      expect(wrapper.emitted('text-layer-rendered')).toHaveLength(2);
    } finally {
      stale.resolve({ items: [] });
      current.resolve({ items: [] });
      wrapper.unmount();
    }
  });

  it('emits text-layer-error when getTextContent fails', async () => {
    const page = makePage({
      pdfjsPage: makePdfjsPage({
        getTextContent: vi.fn(async () => {
          throw new Error('text failed');
        }),
      }),
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = mountPage({
      page,
      hasTextLayer: true,
      config: { pdfLib: { TextLayer: function () {} } },
    });
    await flushPromises();
    expect(wrapper.emitted('text-layer-error')).toBeTruthy();
    errSpy.mockRestore();
  });

  it('skips text layer render if pdfLib.TextLayer is missing', async () => {
    const page = makePage();
    const wrapper = mountPage({
      page,
      hasTextLayer: true,
      config: { pdfLib: {} },
    });
    await flushPromises();
    expect(wrapper.emitted('text-layer-rendered')).toBeFalsy();
  });

  it('emits bypass-selection when mousedown target is not a SPAN', async () => {
    const wrapper = mountPage();
    await flushPromises();
    const el = wrapper.find('.sd-pdf-viewer-page');
    await el.trigger('mousedown');
    expect(wrapper.emitted('bypass-selection')).toBeTruthy();
  });

  it('calls pdfjsPage.cleanup on unmount', async () => {
    const page = makePage();
    const wrapper = mountPage({ page });
    await flushPromises();
    wrapper.unmount();
    expect(page.pdfjsPage.cleanup).toHaveBeenCalled();
  });

  it('pageNumber falls back to 0 when page is not in pages array', () => {
    const orphan = makePage({ pageId: 'orphan' });
    const wrapper = mount(PdfViewerPage, {
      props: {
        config: { pdfLib: {} },
        page: orphan,
        pages: [makePage({ pageId: 'other' })],
        scale: 1,
      },
    });
    expect(wrapper.find('.sd-pdf-viewer-page').attributes('data-page-number')).toBe('0');
  });
});
