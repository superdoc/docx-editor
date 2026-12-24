import { describe, it, expect, vi } from 'vite-plus/test';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import Ruler from '@superdoc/common/components/editor/Ruler.vue';
import type {
  RulerContext,
  RulerPageLayout,
  RulerSetMarginsInput,
  RulerSetMarginsResult,
  RulerViewedPage,
} from '@superdoc/common/components/editor/ruler-types.ts';

type ActiveRulerListener = (context: RulerContext | null) => void;

function htmlElement(element: Element | null): HTMLElement {
  if (!(element instanceof HTMLElement)) throw new Error('expected an HTML element');
  return element;
}

function buildContext(overrides: Partial<RulerContext> = {}): RulerContext {
  return {
    sectionId: 'sectionId-0',
    sectionIndex: 0,
    pageIndex: 0,
    base: {
      widthPx: 816,
      heightPx: 1056,
      marginTopPx: 96,
      marginRightPx: 96,
      marginBottomPx: 96,
      marginLeftPx: 96,
    },
    zoom: { scale: 1 },
    editable: true,
    renderEpoch: 1,
    ...overrides,
  };
}

function viewedPage(
  context: RulerContext = buildContext(),
  rect: RulerViewedPage['rect'] = { left: 210, top: 483, width: 816, height: 1056 },
): RulerViewedPage {
  return { mountId: 'mount-0', pageId: `page-${context.pageIndex}`, commitSequence: 1, modeVersion: 0, context, rect };
}

function makePageLayout({
  initialContext = buildContext(),
  setMarginsResult,
}: {
  initialContext?: RulerContext;
  setMarginsResult?: (input: RulerSetMarginsInput) => RulerSetMarginsResult;
} = {}) {
  let context = initialContext;
  const subscribers = new Set<ActiveRulerListener>();
  return {
    setMargins: vi.fn<RulerPageLayout['setMargins']>(async (input) => {
      if (setMarginsResult) return setMarginsResult(input);
      return {
        status: 'committed',
        sectionId: context?.sectionId ?? 'sectionId-0',
        sectionIndex: context?.sectionIndex ?? 0,
        applied: input,
        renderEpoch: (context?.renderEpoch ?? 1) + 1,
      };
    }),
    listSections: vi.fn<RulerPageLayout['listSections']>(() => [{ sectionId: 'sectionId-0' }]),
    getActiveRulerContext: vi.fn(() => context),
    getViewedRulerPage: vi.fn<() => RulerViewedPage | null>(() => viewedPage(context)),
    subscribeActiveRulerContext: vi.fn((listener: ActiveRulerListener) => {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    }),
    __publish(next: RulerContext) {
      context = next;
      for (const fn of subscribers) fn(next);
    },
    __setContext(next: RulerContext) {
      context = next;
    },
    __subscriberCount: () => subscribers.size,
  };
}

interface MountedRuler {
  element: Element;
}

function dragLeftHandleTo(wrapper: MountedRuler, clientX: number) {
  const left = htmlElement(wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]'));
  const rect = new DOMRect(0, 0, 816, 25);
  const ruler = htmlElement(wrapper.element.querySelector('.sd-page-ruler'));
  ruler.getBoundingClientRect = () => rect;
  left.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 96, clientY: 12 }));
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX, clientY: 12 }));
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX, clientY: 12 }));
}

function setVerticalRulerRect(wrapper: MountedRuler) {
  const rail = htmlElement(wrapper.element.querySelector('.sd-page-ruler__vertical'));
  rail.getBoundingClientRect = () => new DOMRect(-25, 25, 25, 1056);
}

function dragTopHandleTo(wrapper: MountedRuler, clientY: number) {
  const top = htmlElement(wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="top"]'));
  setVerticalRulerRect(wrapper);
  top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: -12, clientY: 121 }));
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: -12, clientY }));
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: -12, clientY }));
}

function dragBottomHandleTo(wrapper: MountedRuler, clientY: number) {
  const bottom = htmlElement(wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="bottom"]'));
  setVerticalRulerRect(wrapper);
  bottom.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: -12, clientY: 985 }));
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: -12, clientY }));
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: -12, clientY }));
}

function deferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('Ruler', () => {
  it.each(['top', 'bottom'])('sets the %s margin on the viewed page from the ruler settings', async (side) => {
    const pageLayout = makePageLayout();
    const page = viewedPage(buildContext({ sectionId: 'viewed-section', sectionIndex: 1, pageIndex: 3 }));
    pageLayout.getViewedRulerPage.mockReturnValue(page);
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: page } });
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    await wrapper.get('select').setValue('margin-' + side);
    await wrapper.get('input').setValue('1.5');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledWith({ sectionId: 'viewed-section', [side]: 1.5 });
    wrapper.unmount();
  });

  it('refreshes an untouched margin without writing back its old value', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    expect(wrapper.get('input').element.value).toBe('1');
    pageLayout.__publish(buildContext({ base: { ...buildContext().base, marginLeftPx: 144 }, renderEpoch: 2 }));
    await flushPromises();
    expect(wrapper.get('input').element.value).toBe('1.5');
    await wrapper.get('form').trigger('submit');
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('renders all four page-margin handles', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    const handles = wrapper.element.querySelectorAll('[data-superdoc-v2-ruler-handle]');
    const sides = Array.from(handles).map((el) =>
      el instanceof Element ? el.getAttribute('data-superdoc-v2-ruler-handle') : null,
    );
    expect(sides.sort()).toEqual(['bottom', 'left', 'right', 'top']);
    wrapper.unmount();
  });

  it('anchors vertical controls to the viewed page and follows viewport changes without a page-height rail', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, {
      props: {
        pageLayout,
        viewedPage: viewedPage(),
      },
    });
    await flushPromises();

    const rail = wrapper.element.querySelector('.sd-page-ruler__vertical');
    expect(rail.style.left).toBe('210px');
    expect(rail.style.top).toBe('483px');
    expect(rail.style.height).toBe('0px');
    expect(rail.style.position).toBe('fixed');

    const top = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="top"]');
    const bottom = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="bottom"]');
    expect(Number.parseFloat(rail.style.top) + Number.parseFloat(top.style.top)).toBe(579);
    expect(Number.parseFloat(rail.style.top) + Number.parseFloat(bottom.style.top)).toBe(1443);

    await wrapper.setProps({
      viewedPage: viewedPage(buildContext(), { left: 142, top: 275, width: 816, height: 1056 }),
    });
    expect(rail.style.left).toBe('142px');
    expect(rail.style.top).toBe('275px');
    expect(Number.parseFloat(rail.style.top) + Number.parseFloat(top.style.top)).toBe(371);
    expect(Number.parseFloat(rail.style.top) + Number.parseFloat(bottom.style.top)).toBe(1235);

    await wrapper.setProps({ viewedPage: null });
    expect(rail.style.visibility).toBe('hidden');
    wrapper.unmount();
  });

  it('generates tick definitions from the active context base', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    const ticks = wrapper.element.querySelectorAll('.sd-page-ruler__tick');
    expect(ticks.length).toBeGreaterThan(0);
    expect(wrapper.get('[data-superdoc-v2-ruler-handle="left"]').attributes('aria-label')).toBe('Left margin 1 in');
    expect(wrapper.findAll('.sd-page-ruler__numbering').map((label) => label.text())).not.toContain('1');
    expect([...ticks].every((tick) => tick.getAttribute('aria-hidden') === 'true')).toBe(true);
    wrapper.unmount();
  });

  it('reads handle positions from the active context section geometry', async () => {
    const pageLayout = makePageLayout({
      initialContext: buildContext({
        base: {
          widthPx: 816,
          heightPx: 1056,
          marginTopPx: 48,
          marginRightPx: 72,
          marginBottomPx: 60,
          marginLeftPx: 96,
        },
      }),
    });
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: pageLayout.getViewedRulerPage() } });
    await flushPromises();
    const left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    const right = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="right"]');
    expect(left.style.left).toBe('96px');
    expect(right.style.left).toBe('744px');
    const top = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="top"]');
    const bottom = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="bottom"]');
    expect(top.style.top).toBe('48px');
    expect(bottom.style.top).toBe('996px');
    wrapper.unmount();
  });

  it('retargets handles when the active section changes', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    let left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    expect(left.style.left).toBe('96px');
    pageLayout.__publish(
      buildContext({
        sectionId: 'sectionId-1',
        sectionIndex: 1,
        pageIndex: 1,
        renderEpoch: 2,
        base: {
          widthPx: 1056,
          heightPx: 816,
          marginTopPx: 96,
          marginRightPx: 60,
          marginBottomPx: 96,
          marginLeftPx: 120,
        },
      }),
    );
    await flushPromises();
    left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    const right = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="right"]');
    expect(left.style.left).toBe('120px');
    expect(right.style.left).toBe('996px');
    expect(wrapper.element.getAttribute('data-superdoc-v2-ruler-section')).toBe('sectionId-1');
    wrapper.unmount();
  });

  it('rescales handle/tick positions on a zoom context update', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    expect(wrapper.element.querySelector('.sd-page-ruler').style.width).toBe('816px');
    pageLayout.__publish(buildContext({ renderEpoch: 2, zoom: { scale: 1.5 } }));
    await flushPromises();
    expect(wrapper.element.querySelector('.sd-page-ruler').style.width).toBe('1224px');
    wrapper.unmount();
  });

  it('subscribes to active ruler context on mount and unsubscribes on unmount', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    expect(pageLayout.subscribeActiveRulerContext).toHaveBeenCalledTimes(1);
    expect(pageLayout.__subscriberCount()).toBe(1);
    wrapper.unmount();
    expect(pageLayout.__subscriberCount()).toBe(0);
  });

  it('display-only context does not start a drag or dispatch a commit', async () => {
    const pageLayout = makePageLayout({
      initialContext: buildContext({ editable: false }),
    });
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    expect(wrapper.element.getAttribute('data-superdoc-v2-ruler-editable')).toBe('false');
    const left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    expect(left.className).toContain('sd-page-ruler__margin-handle--display-only');
    dragLeftHandleTo(wrapper, 200);
    await flushPromises();
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('a committed drag targets the active sectionId and emits page-margins-change', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    dragLeftHandleTo(wrapper, 200);
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledTimes(1);
    expect(pageLayout.setMargins.mock.calls[0][0]).toMatchObject({ sectionId: 'sectionId-0' });
    const events = wrapper.emitted('page-margins-change') ?? [];
    expect(events.length).toBe(1);
    expect(events[0][0]).toMatchObject({ sectionId: 'sectionId-0', sectionIndex: 0, side: 'left' });
    wrapper.unmount();
  });

  it('commits a top-margin drag to the viewed section while the horizontal ruler is display-only', async () => {
    const pageLayout = makePageLayout();
    const target = viewedPage(buildContext({ sectionId: 'sectionId-1', sectionIndex: 1, pageIndex: 1 }));
    pageLayout.__setContext(buildContext({ editable: false }));
    pageLayout.getViewedRulerPage.mockReturnValue(target);
    pageLayout.setMargins.mockResolvedValue({
      status: 'committed',
      sectionId: 'sectionId-1',
      sectionIndex: 1,
      applied: { top: 175 / 96 },
      renderEpoch: 2,
    });
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: target } });
    await flushPromises();

    dragTopHandleTo(wrapper, 200);
    await flushPromises();

    expect(pageLayout.setMargins).toHaveBeenCalledTimes(1);
    expect(pageLayout.setMargins.mock.calls[0][0]).toMatchObject({
      sectionId: 'sectionId-1',
      top: 175 / 96,
    });
    const events = wrapper.emitted('page-margins-change') ?? [];
    expect(events).toHaveLength(1);
    expect(events[0][0]).toMatchObject({
      sectionId: 'sectionId-1',
      sectionIndex: 1,
      side: 'top',
      value: 175 / 96,
    });
    wrapper.unmount();
  });

  it('commits bottom-margin drags through the viewed section bridge', async () => {
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: pageLayout.getViewedRulerPage() } });
    await flushPromises();

    dragBottomHandleTo(wrapper, 900);
    await flushPromises();

    expect(pageLayout.setMargins).toHaveBeenCalledTimes(1);
    expect(pageLayout.setMargins.mock.calls[0][0]).toMatchObject({
      sectionId: 'sectionId-0',
      bottom: 181 / 96,
    });
    const events = wrapper.emitted('page-margins-change') ?? [];
    expect(events).toHaveLength(1);
    expect(events[0][0]).toMatchObject({
      sectionId: 'sectionId-0',
      sectionIndex: 0,
      side: 'bottom',
      value: 181 / 96,
    });
    wrapper.unmount();
  });

  it.each(
    ['top', 'bottom'].flatMap((side) => ['release', 'stationary move', 'return'].map((motion) => [side, motion])),
  )('preserves the %s margin on a short page after %s', async (side, motion) => {
    const context = buildContext({ base: { ...buildContext().base, heightPx: 384 } });
    const start = viewedPage(context, { left: 210, top: 483, width: 816, height: 384 });
    const pageLayout = makePageLayout({ initialContext: context });
    pageLayout.getViewedRulerPage.mockReturnValue(start);
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
    const handle = htmlElement(wrapper.get(`[data-superdoc-v2-ruler-handle="${side}"]`).element);
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 121 }));
    if (motion === 'return') window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 141 }));
    if (motion !== 'release') window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 121 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 121 }));
    await flushPromises();
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    expect(handle.style.top).toBe(side === 'top' ? '96px' : '288px');
    wrapper.unmount();
  });

  it('preserves the margin when the pointer and short page move together', async () => {
    const context = buildContext({ base: { ...buildContext().base, heightPx: 384 } });
    const start = viewedPage(context, { left: 210, top: 483, width: 816, height: 384 });
    const pageLayout = makePageLayout({ initialContext: context });
    pageLayout.getViewedRulerPage.mockReturnValue(start);
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
    const top = htmlElement(wrapper.get('[data-superdoc-v2-ruler-handle="top"]').element);
    top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 121 }));
    const moved = { ...start, rect: { ...start.rect, top: start.rect.top - 50 } };
    pageLayout.getViewedRulerPage.mockReturnValue(moved);
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 71 }));
    await flushPromises();
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    expect(top.style.top).toBe('96px');
    wrapper.unmount();
  });

  it('preserves a fractional top margin on a stationary click', async () => {
    const context = buildContext({
      base: { ...buildContext().base, heightPx: 384, marginTopPx: 1067 / 15, marginBottomPx: 1701 / 15 },
    });
    const start = viewedPage(context, { left: 210, top: 483, width: 816, height: 384 });
    const pageLayout = makePageLayout({ initialContext: context });
    pageLayout.getViewedRulerPage.mockReturnValue(start);
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
    htmlElement(wrapper.get('[data-superdoc-v2-ruler-handle="top"]').element).dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, clientY: 121 }),
    );
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 121 }));
    await flushPromises();
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it.each([
    ['top', 122, undefined],
    ['top', 120, { top: 95 / 96 }],
    ['bottom', 120, undefined],
    ['bottom', 122, { bottom: 95 / 96 }],
  ])('does not snap the %s handle against a short-page drag to %i', async (side, clientY, margin) => {
    const context = buildContext({ base: { ...buildContext().base, heightPx: 384 } });
    const start = viewedPage(context, { left: 210, top: 483, width: 816, height: 384 });
    const pageLayout = makePageLayout({ initialContext: context });
    pageLayout.getViewedRulerPage.mockReturnValue(start);
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
    htmlElement(wrapper.get(`[data-superdoc-v2-ruler-handle="${side}"]`).element).dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, clientY: 121 }),
    );
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY }));
    await flushPromises();
    if (margin) expect(pageLayout.setMargins).toHaveBeenCalledWith({ sectionId: 'sectionId-0', ...margin });
    else expect(pageLayout.setMargins).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it.each([
    ['top', 50],
    ['bottom', -50],
  ])('tracks %s handle when a short page moves under the pointer', async (side, pageOffset) => {
    const context = buildContext({ base: { ...buildContext().base, heightPx: 384 } });
    const start = viewedPage(context, { left: 210, top: 483, width: 816, height: 384 });
    const pageLayout = makePageLayout({ initialContext: context });
    pageLayout.getViewedRulerPage.mockReturnValue(start);
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
    const handle = htmlElement(wrapper.get(`[data-superdoc-v2-ruler-handle="${side}"]`).element);
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 121 }));
    const moved = { ...start, rect: { ...start.rect, top: start.rect.top + pageOffset } };
    pageLayout.getViewedRulerPage.mockReturnValue(moved);
    await wrapper.setProps({ viewedPage: moved });
    expect(handle.style.top).toBe(side === 'top' ? '46px' : '338px');
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 121 }));
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledWith({ sectionId: 'sectionId-0', [side]: 46 / 96 });
    wrapper.unmount();
  });

  it('keeps a held handle under a stationary pointer when the viewed page scrolls', async () => {
    const start = viewedPage();
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
    const top = htmlElement(wrapper.get('[data-superdoc-v2-ruler-handle="top"]').element);
    top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 121 }));
    const scrolled = { ...start, rect: { ...start.rect, top: start.rect.top - 50 } };
    pageLayout.getViewedRulerPage.mockReturnValue(scrolled);
    await wrapper.setProps({ viewedPage: scrolled });
    expect(top.style.top).toBe('146px');
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 121 }));
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledWith({ sectionId: 'sectionId-0', top: 146 / 96 });
    wrapper.unmount();
  });

  it('uses current page geometry at release before a scroll update is published', async () => {
    const start = viewedPage();
    const pageLayout = makePageLayout();
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
    const top = htmlElement(wrapper.get('[data-superdoc-v2-ruler-handle="top"]').element);
    top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 121 }));
    pageLayout.getViewedRulerPage.mockReturnValue({ ...start, rect: { ...start.rect, top: start.rect.top - 50 } });
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 121 }));
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledWith({ sectionId: 'sectionId-0', top: 146 / 96 });
    wrapper.unmount();
  });

  it.each(['page', 'zoom', 'mode', 'editor', 'source'])(
    'cancels a vertical drag when its %s changes before release',
    async (change) => {
      const pageLayout = makePageLayout();
      const start = viewedPage();
      const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: start } });
      const top = htmlElement(wrapper.get('[data-superdoc-v2-ruler-handle="top"]').element);
      top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientY: 121 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 145 }));
      await flushPromises();
      expect(top.style.top).toBe('120px');
      const changed: Record<string, RulerViewedPage> = {
        page: viewedPage(buildContext({ sectionId: 'sectionId-1', sectionIndex: 1, pageIndex: 1 })),
        zoom: viewedPage(buildContext({ zoom: { scale: 0.5 } })),
        mode: { ...start, modeVersion: 2 },
        source: { ...start, commitSequence: 2 },
      };
      const otherLayout = makePageLayout();
      if (change === 'editor') await wrapper.setProps({ pageLayout: otherLayout });
      else pageLayout.getViewedRulerPage.mockReturnValue(changed[change]);
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 145 }));
      await flushPromises();
      expect(pageLayout.setMargins).not.toHaveBeenCalled();
      expect(otherLayout.setMargins).not.toHaveBeenCalled();
      expect(top.style.top).toBe('96px');
      wrapper.unmount();
    },
  );

  it('keeps the new page handles and emits the original section receipt when scrolling during a commit', async () => {
    const original = viewedPage();
    const pageLayout = makePageLayout();
    const commit = deferred<RulerSetMarginsResult>();
    pageLayout.setMargins.mockReturnValue(commit.promise);
    pageLayout.listSections.mockReturnValue([
      { sectionId: 'sectionId-0', margins: { top: 1.25, bottom: 1, left: 1, right: 1 } },
    ]);
    const wrapper = mount(Ruler, { props: { pageLayout, viewedPage: original } });
    dragTopHandleTo(wrapper, 145);
    const later = viewedPage(
      buildContext({
        sectionId: 'sectionId-1',
        sectionIndex: 1,
        pageIndex: 1,
        base: { ...buildContext().base, marginTopPx: 48, heightPx: 672 },
      }),
    );
    pageLayout.getViewedRulerPage.mockReturnValue(later);
    await wrapper.setProps({ viewedPage: later });
    commit.resolve({
      status: 'committed',
      sectionId: 'sectionId-0',
      sectionIndex: 0,
      applied: { top: 1.25 },
      renderEpoch: 2,
    });
    await flushPromises();
    expect(htmlElement(wrapper.get('[data-superdoc-v2-ruler-handle="top"]').element).style.top).toBe('48px');
    expect(wrapper.emitted('page-margins-change')).toEqual([
      [
        {
          sectionId: 'sectionId-0',
          sectionIndex: 0,
          side: 'top',
          value: 1.25,
          pageMargins: { top: 1.25, bottom: 1, left: 1, right: 1 },
        },
      ],
    ]);
    wrapper.unmount();
  });

  it('keeps a committed handle position while worker margin context is stale', async () => {
    const pageLayout = makePageLayout();
    pageLayout.setMargins.mockImplementation(async (input) => {
      pageLayout.__publish(buildContext({ renderEpoch: 2 }));
      return {
        status: 'committed',
        sectionId: 'sectionId-0',
        sectionIndex: 0,
        applied: input,
        renderEpoch: 2,
      };
    });
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();

    dragLeftHandleTo(wrapper, 200);
    await flushPromises();

    const left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    expect(left.style.left).toBe('200px');
    wrapper.unmount();
  });

  it('ignores stale same-section publishes after a commit until the committed margin is published', async () => {
    const pageLayout = makePageLayout();
    const commit = deferred<RulerSetMarginsResult>();
    pageLayout.setMargins.mockReturnValue(commit.promise);
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();

    dragLeftHandleTo(wrapper, 200);
    commit.resolve({
      status: 'committed',
      sectionId: 'sectionId-0',
      sectionIndex: 0,
      applied: { left: 200 / 96 },
      renderEpoch: 2,
    });
    await flushPromises();

    pageLayout.__publish(buildContext({ renderEpoch: 2 }));
    await flushPromises();
    const left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    expect(left.style.left).toBe('200px');

    pageLayout.__publish(
      buildContext({
        renderEpoch: 3,
        base: { ...buildContext().base, marginLeftPx: 200 },
      }),
    );
    pageLayout.__publish(
      buildContext({
        renderEpoch: 4,
        base: { ...buildContext().base, marginLeftPx: 160 },
      }),
    );
    await flushPromises();
    expect(left.style.left).toBe('160px');
    wrapper.unmount();
  });

  it('allows dragging the sibling handle while a committed handle is still pending', async () => {
    const pageLayout = makePageLayout();
    pageLayout.setMargins.mockImplementation(async (input) => ({
      status: 'committed',
      sectionId: 'sectionId-0',
      sectionIndex: 0,
      applied: input,
      renderEpoch: 200,
    }));
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();

    dragLeftHandleTo(wrapper, 200);
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledTimes(1);

    const right = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="right"]');
    const ruler = wrapper.element.querySelector('.sd-page-ruler');
    ruler.getBoundingClientRect = () => ({ left: 0, top: 0, width: 816, height: 25, right: 816, bottom: 25 });
    right.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 720, clientY: 12 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 680, clientY: 12 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 680, clientY: 12 }));
    await flushPromises();

    expect(pageLayout.setMargins).toHaveBeenCalledTimes(2);
    expect(pageLayout.setMargins.mock.calls[1][0]).toMatchObject({ sectionId: 'sectionId-0' });
    expect(pageLayout.setMargins.mock.calls[1][0].right).toBeCloseTo((816 - 680) / 96, 4);
    wrapper.unmount();
  });

  it('keeps the committed handle non-draggable when commit renderEpoch never arrives', async () => {
    const pageLayout = makePageLayout();
    pageLayout.setMargins.mockImplementation(async (input) => ({
      status: 'committed',
      sectionId: 'sectionId-0',
      sectionIndex: 0,
      applied: input,
      renderEpoch: 200,
    }));
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();

    dragLeftHandleTo(wrapper, 200);
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledTimes(1);

    pageLayout.__publish(
      buildContext({
        renderEpoch: 11,
        base: { ...buildContext().base, marginLeftPx: 200 },
      }),
    );
    await flushPromises();

    dragLeftHandleTo(wrapper, 300);
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledTimes(1);
    const left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    expect(left.style.left).toBe('200px');
    wrapper.unmount();
  });

  it('on dispatch rejection, snaps back and does not emit page-margins-change', async () => {
    const pageLayout = makePageLayout({
      setMarginsResult: () => ({ status: 'rejected', reason: 'mutation-failed' }),
    });
    const wrapper = mount(Ruler, { props: { pageLayout } });
    await flushPromises();
    dragLeftHandleTo(wrapper, 200);
    await flushPromises();
    expect(pageLayout.setMargins).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('page-margins-change')).toBeUndefined();
    const left = wrapper.element.querySelector('[data-superdoc-v2-ruler-handle="left"]');
    expect(left.style.left).toBe('96px');
    wrapper.unmount();
  });
});

describe('Ruler paragraph indent markers', () => {
  const paragraph = (overrides: Partial<NonNullable<RulerContext['paragraph']>> = {}) => ({
    firstParagraphId: 'p-first',
    lastParagraphId: 'p-first',
    count: 1,
    leftPx: 48,
    rightPx: 0,
    firstLinePx: 0,
    hangingPx: 24,
    insetStartPx: 0,
    insetEndPx: 0,
    editable: true,
    ...overrides,
  });

  function mountWithIndents(
    context: RulerContext = buildContext({ paragraph: paragraph() }),
    result: Awaited<ReturnType<NonNullable<RulerPageLayout['setParagraphIndent']>>> = {
      status: 'committed',
      renderEpoch: 2,
    },
    measurementUnit: 'in' | 'cm' = 'in',
  ) {
    const pageLayout = Object.assign(makePageLayout({ initialContext: context }), {
      setParagraphIndent: vi.fn<NonNullable<RulerPageLayout['setParagraphIndent']>>(async () => result),
    });
    const wrapper = mount(Ruler, { props: { pageLayout, measurementUnit } });
    return { pageLayout, wrapper };
  }

  const marker = (wrapper: MountedRuler, kind: string) =>
    htmlElement(wrapper.element.querySelector(`[data-superdoc-v2-ruler-indent="${kind}"]`));

  function dragIndent(wrapper: MountedRuler, kind: string, fromX: number, toX: number, altKey = false) {
    const ruler = htmlElement(wrapper.element.querySelector('.sd-page-ruler'));
    ruler.getBoundingClientRect = () => new DOMRect(0, 0, 816, 25);
    marker(wrapper, kind).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: fromX, clientY: 20 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: toX, clientY: 20, altKey }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: toX, clientY: 20, altKey }));
  }

  const write = (marker: string, positionTwips: number) => ({
    firstParagraphId: 'p-first',
    lastParagraphId: 'p-first',
    marker,
    positionTwips,
  });

  it.each(['first-line', 'hanging', 'left', 'right'])('commits the %s marker from the ruler settings', async (kind) => {
    const { wrapper, pageLayout } = mountWithIndents();
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    await wrapper.get('select').setValue('indent-' + kind);
    await wrapper.get('input').setValue('0.75');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write(kind, 1080));
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('keeps a typed indent when the same paragraph updates', async () => {
    const { wrapper, pageLayout } = mountWithIndents();
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    await wrapper.get('select').setValue('indent-first-line');
    await wrapper.get('input').setValue('0.75');
    pageLayout.__publish(buildContext({ paragraph: paragraph({ leftPx: 120 }), renderEpoch: 2 }));
    await flushPromises();
    expect(wrapper.get('input').element.value).toBe('0.75');
    await wrapper.get('form').trigger('submit');
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('first-line', 1080));
    wrapper.unmount();
  });

  it.each([
    { name: 'First line position', marker: 'first-line' },
    { name: 'Other lines position', marker: 'hanging' },
  ])('measures $name from the text edge when the paragraph already has a left indent', async ({ name, marker }) => {
    const { wrapper, pageLayout } = mountWithIndents(buildContext({ paragraph: paragraph({ hangingPx: 0 }) }));
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    const option = wrapper.findAll('option').find((entry) => entry.text() === name);
    if (!option) throw new Error('Missing position option ' + name);
    await wrapper.get('select').setValue(option.element.value);
    const input = wrapper.get('input');
    expect(input.element.value).toBe('0.5');
    expect(input.attributes('aria-label')).toBe(name + ' (in)');
    const description = 'Measured from the left edge of the text area.';
    expect(input.attributes('aria-description')).toBe(description);
    expect(wrapper.text()).toContain(description);
    await input.setValue('0.25');
    await wrapper.get('form').trigger('submit');
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write(marker, 360));
    wrapper.unmount();
  });

  it('keeps the section margin draft when the active paragraph changes', async () => {
    const { wrapper, pageLayout } = mountWithIndents();
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    await wrapper.get('input').setValue('1.5');
    pageLayout.__publish(buildContext({ paragraph: paragraph({ firstParagraphId: 'p-other' }) }));
    await flushPromises();
    expect(wrapper.get('input').element.value).toBe('1.5');
    await wrapper.get('form').trigger('submit');
    expect(pageLayout.setMargins).toHaveBeenCalledWith({ sectionId: 'sectionId-0', left: 1.5 });
    wrapper.unmount();
  });

  it('keeps the selected indent and draft when viewed-page margins become available', async () => {
    const { wrapper, pageLayout } = mountWithIndents();
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    await wrapper.get('select').setValue('indent-first-line');
    await wrapper.get('input').setValue('0.75');
    await wrapper.setProps({ viewedPage: viewedPage() });
    expect(wrapper.get('select').element.value).toBe('indent-first-line');
    expect(wrapper.get('input').element.value).toBe('0.75');
    await wrapper.get('form').trigger('submit');
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('first-line', 1080));
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('dismisses an indent draft when the active paragraph changes', async () => {
    const { wrapper, pageLayout } = mountWithIndents();
    await flushPromises();
    await wrapper.get('.sd-page-ruler__settings').trigger('click');
    await flushPromises();
    await wrapper.get('select').setValue('indent-first-line');
    expect(wrapper.find('form').exists()).toBe(true);
    pageLayout.__publish(buildContext({ paragraph: paragraph({ firstParagraphId: 'p-other' }) }));
    await flushPromises();
    expect(wrapper.find('form').exists()).toBe(false);
    expect(pageLayout.setParagraphIndent).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('places Word markers from the paragraph indents relative to the page margins', async () => {
    const { wrapper } = mountWithIndents();
    await flushPromises();
    expect(marker(wrapper, 'left').style.left).toBe('144px');
    expect(marker(wrapper, 'hanging').style.left).toBe('144px');
    expect(marker(wrapper, 'first-line').style.left).toBe('120px');
    expect(marker(wrapper, 'right').style.left).toBe('720px');
    wrapper.unmount();
  });

  it('scales markers with zoom and adds content-control frame insets', async () => {
    const { wrapper } = mountWithIndents(
      buildContext({ zoom: { scale: 0.5 }, paragraph: paragraph({ insetStartPx: 4, insetEndPx: 6 }) }),
    );
    await flushPromises();
    expect(marker(wrapper, 'left').style.left).toBe('74px');
    expect(marker(wrapper, 'right').style.left).toBe('357px');
    wrapper.unmount();
  });

  it('hides markers when the context has no paragraph and moves them on a new context', async () => {
    const { pageLayout, wrapper } = mountWithIndents(buildContext({ paragraph: null }));
    await flushPromises();
    expect(wrapper.element.querySelectorAll('[data-superdoc-v2-ruler-indent]')).toHaveLength(0);
    pageLayout.__publish(buildContext({ paragraph: paragraph({ leftPx: 96, hangingPx: 0 }) }));
    await flushPromises();
    expect(marker(wrapper, 'left').style.left).toBe('192px');
    expect(marker(wrapper, 'first-line').style.left).toBe('192px');
    wrapper.unmount();
  });

  it('renders display-only markers that do not write when the paragraph is not editable', async () => {
    const { pageLayout, wrapper } = mountWithIndents(
      buildContext({ paragraph: paragraph({ editable: false, disabledReason: 'document-protected' }) }),
    );
    await flushPromises();
    expect(marker(wrapper, 'left').classList.contains('sd-ruler__indent--display-only')).toBe(true);
    dragIndent(wrapper, 'left', 144, 192);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('first-line marker changes only the first-line offset and switches to hanging when it crosses left', async () => {
    const { pageLayout, wrapper } = mountWithIndents();
    await flushPromises();
    dragIndent(wrapper, 'first-line', 120, 168);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenLastCalledWith(write('first-line', 1080));
    dragIndent(wrapper, 'first-line', 120, 130);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenLastCalledWith(write('first-line', 540));
    wrapper.unmount();
  });

  it('hanging marker moves the left indent while the first line stays in place', async () => {
    const { pageLayout, wrapper } = mountWithIndents();
    await flushPromises();
    dragIndent(wrapper, 'hanging', 144, 192);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('hanging', 1440));
    wrapper.unmount();
  });

  it('left block moves the left indent and keeps the first-line offset', async () => {
    const { pageLayout, wrapper } = mountWithIndents();
    await flushPromises();
    dragIndent(wrapper, 'left', 144, 192);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('left', 1440));
    expect(pageLayout.setMargins).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('right marker writes only the right indent and keeps the minimum text width', async () => {
    const { pageLayout, wrapper } = mountWithIndents();
    await flushPromises();
    dragIndent(wrapper, 'right', 720, 672);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenLastCalledWith(write('right', 720));
    dragIndent(wrapper, 'right', 720, 100);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenLastCalledWith(write('right', (720 - 144) * 15 - 820));
    wrapper.unmount();
  });

  it('keeps markers on the page when dragged past its edge', async () => {
    const { pageLayout, wrapper } = mountWithIndents();
    await flushPromises();
    dragIndent(wrapper, 'hanging', 144, -50);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('hanging', -1440));
    wrapper.unmount();
  });

  it('snaps to quarter centimetres in cm units', async () => {
    const { pageLayout, wrapper } = mountWithIndents(undefined, undefined, 'cm');
    await flushPromises();
    dragIndent(wrapper, 'first-line', 120, 168);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('first-line', 1134));
    wrapper.unmount();
  });

  it('sends the selection span so the host writes every selected paragraph', async () => {
    const { pageLayout, wrapper } = mountWithIndents(
      buildContext({ paragraph: paragraph({ firstParagraphId: 'p-1', lastParagraphId: 'p-3', count: 3 }) }),
    );
    await flushPromises();
    dragIndent(wrapper, 'right', 720, 672);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith({
      firstParagraphId: 'p-1',
      lastParagraphId: 'p-3',
      marker: 'right',
      positionTwips: 720,
    });
    wrapper.unmount();
  });

  it('returns the marker to the committed value when the host rejects the write', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { wrapper } = mountWithIndents(undefined, { status: 'rejected', reason: 'stale-target' });
    await flushPromises();
    dragIndent(wrapper, 'left', 144, 192);
    await flushPromises();
    expect(marker(wrapper, 'left').style.left).toBe('144px');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    wrapper.unmount();
  });

  it('shows the dragged position until the commit settles', async () => {
    const pending = deferred<{ status: 'committed'; renderEpoch: number }>();
    const { pageLayout, wrapper } = mountWithIndents();
    pageLayout.setParagraphIndent.mockImplementation(() => pending.promise);
    await flushPromises();
    dragIndent(wrapper, 'left', 144, 192);
    await flushPromises();
    expect(marker(wrapper, 'left').style.left).toBe('192px');
    pageLayout.__setContext(buildContext({ paragraph: paragraph({ leftPx: 96 }) }));
    pending.resolve({ status: 'committed', renderEpoch: 2 });
    await flushPromises();
    expect(marker(wrapper, 'left').style.left).toBe('192px');
    wrapper.unmount();
  });

  it('drags when the parent passes a non-reactive page layout, as SuperDoc does', async () => {
    const pageLayout = Object.assign(makePageLayout({ initialContext: buildContext({ paragraph: paragraph() }) }), {
      setParagraphIndent: vi.fn<NonNullable<RulerPageLayout['setParagraphIndent']>>(async () => ({
        status: 'committed',
        renderEpoch: 2,
      })),
    });
    const Parent = defineComponent({ render: () => h(Ruler, { pageLayout }) });
    const wrapper = mount(Parent);
    await flushPromises();
    dragIndent(wrapper, 'left', 144, 192);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('left', 1440));
    wrapper.unmount();
  });

  it('moves without snapping while Option is held, like Word', async () => {
    const { pageLayout, wrapper } = mountWithIndents();
    await flushPromises();
    dragIndent(wrapper, 'left', 144, 181, true);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).toHaveBeenCalledWith(write('left', 85 * 15));
    wrapper.unmount();
  });

  it('does not rewrite an off-grid indent when a marker is clicked without moving', async () => {
    const inches = mountWithIndents(buildContext({ paragraph: paragraph({ leftPx: 28.8, hangingPx: 0 }) }));
    await flushPromises();
    for (const kind of ['left', 'hanging', 'first-line']) dragIndent(inches.wrapper, kind, 124.8, 124.8);
    await flushPromises();
    expect(inches.pageLayout.setParagraphIndent).not.toHaveBeenCalled();
    inches.wrapper.unmount();

    const cm = mountWithIndents(buildContext({ paragraph: paragraph({ leftPx: 48, hangingPx: 0 }) }), undefined, 'cm');
    await flushPromises();
    dragIndent(cm.wrapper, 'left', 144, 144);
    await flushPromises();
    expect(cm.pageLayout.setParagraphIndent).not.toHaveBeenCalled();
    cm.wrapper.unmount();
  });

  it('highlights the dragged marker, with hanging and left as one group, like a dragged margin handle', async () => {
    const pending = deferred<{ status: 'committed'; renderEpoch: number }>();
    const { pageLayout, wrapper } = mountWithIndents();
    pageLayout.setParagraphIndent.mockImplementation(() => pending.promise);
    await flushPromises();
    const ruler = htmlElement(wrapper.element.querySelector('.sd-page-ruler'));
    ruler.getBoundingClientRect = () => new DOMRect(0, 0, 816, 25);
    marker(wrapper, 'hanging').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 144, clientY: 20 }));
    await flushPromises();
    expect(marker(wrapper, 'hanging').classList.contains('sd-ruler__indent--active')).toBe(true);
    expect(marker(wrapper, 'left').classList.contains('sd-ruler__indent--active')).toBe(true);
    expect(marker(wrapper, 'first-line').classList.contains('sd-ruler__indent--active')).toBe(false);
    expect(htmlElement(wrapper.element).style.getPropertyValue('--ruler-handle-color')).toContain(
      '--sd-ui-ruler-handle-bg',
    );
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 144, clientY: 20 }));
    await flushPromises();
    expect(marker(wrapper, 'hanging').classList.contains('sd-ruler__indent--active')).toBe(false);
    pending.resolve({ status: 'committed', renderEpoch: 2 });
    wrapper.unmount();
  });

  it('highlights the hanging and left markers together on hover, and nothing when display-only', async () => {
    const { wrapper } = mountWithIndents();
    await flushPromises();
    const active = (kind: string) => marker(wrapper, kind).classList.contains('sd-ruler__indent--active');
    marker(wrapper, 'left').dispatchEvent(new MouseEvent('mouseenter'));
    await flushPromises();
    expect([active('left'), active('hanging'), active('first-line'), active('right')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    marker(wrapper, 'left').dispatchEvent(new MouseEvent('mouseleave'));
    marker(wrapper, 'first-line').dispatchEvent(new MouseEvent('mouseenter'));
    await flushPromises();
    expect([active('left'), active('hanging'), active('first-line'), active('right')]).toEqual([
      false,
      false,
      true,
      false,
    ]);
    wrapper.unmount();

    const readOnly = mountWithIndents(buildContext({ paragraph: paragraph({ editable: false }) }));
    await flushPromises();
    marker(readOnly.wrapper, 'left').dispatchEvent(new MouseEvent('mouseenter'));
    await flushPromises();
    expect(marker(readOnly.wrapper, 'left').classList.contains('sd-ruler__indent--active')).toBe(false);
    readOnly.wrapper.unmount();
  });

  it('labels the markers from the editor UI strings, localized through i18n', async () => {
    const english = mountWithIndents();
    await flushPromises();
    expect(['first-line', 'hanging', 'left', 'right'].map((kind) => marker(english.wrapper, kind).title)).toEqual([
      'First Line Indent',
      'Hanging Indent',
      'Left Indent',
      'Right Indent',
    ]);
    english.wrapper.unmount();

    const pageLayout = Object.assign(makePageLayout({ initialContext: buildContext({ paragraph: paragraph() }) }), {
      setParagraphIndent: vi.fn<NonNullable<RulerPageLayout['setParagraphIndent']>>(),
    });
    const lookup = (key: string) => (key === 'editor.rulerHangingIndent' ? 'Sangría francesa' : undefined);
    const spanish = mount(Ruler, { props: { pageLayout, i18n: { locale: 'es', lang: 'es', lookup } } });
    await flushPromises();
    expect(marker(spanish, 'hanging').title).toBe('Sangría francesa');
    expect(marker(spanish, 'left').title).toBe('Left Indent');
    spanish.unmount();
  });

  it('does not write when the marker is released where it started', async () => {
    const { pageLayout, wrapper } = mountWithIndents();
    await flushPromises();
    dragIndent(wrapper, 'left', 144, 145);
    await flushPromises();
    expect(pageLayout.setParagraphIndent).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
