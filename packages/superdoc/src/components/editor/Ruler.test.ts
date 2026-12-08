import { describe, it, expect, vi } from 'vite-plus/test';
import { flushPromises, mount } from '@vue/test-utils';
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
