import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, onBeforeUpdate, shallowRef, type Component } from 'vue';
import FloatingComments from './FloatingComments.vue';
import { makeV2CommentsAdapter } from '../../test-support/v2-review-adapters.js';
import useComment from './use-comment.js';
import { useCommentsStore } from '../../stores/comments-store.js';
import { useSuperdocStore } from '../../stores/superdoc-store.js';
import type { PageMetricsHandle, PageMetricsSnapshot } from '../../public/ui/page-metrics.js';
import type { RuntimeDocument } from '../../core/types/index.js';
import type { ReviewInstance } from '../../stores/helpers/review-presentation.js';

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const makeRect = (top: number, height = 110) => ({
  x: 0,
  y: top,
  top,
  left: 0,
  right: 300,
  bottom: top + height,
  width: 300,
  height,
  toJSON: () => ({}),
});

const readTranslateY = (element: HTMLElement | null) => {
  const match = element?.style?.transform?.match(/translateY\((-?[\d.]+)px\)/);
  return match ? Number(match[1]) : 0;
};

const makeTrackedChange = (id: string) =>
  useComment({
    commentId: id,
    fileId: 'doc-1',
    commentText: '',
    trackedChange: true,
    trackedChangeText: id,
    trackedChangeType: 'delete',
    trackedChangeDisplayType: 'delete',
    trackedChangeCanonicalId: id,
    trackedChangeAnchorKey: `tc::body::${id}`,
  });

const makeComment = (id: string) =>
  useComment({
    commentId: id,
    fileId: 'doc-1',
    commentText: id,
  });

const makePosition = (id: string, top: number) => ({
  key: id,
  threadId: id,
  kind: 'trackedChange',
  storyKey: 'body',
  bounds: { top, bottom: top + 20, left: 0, right: 100 },
  rects: [{ top, bottom: top + 20, left: 0, right: 100 }],
});

const settleLayout = async () => {
  await nextTick();
  await flushPromises();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await nextTick();
  await flushPromises();
};

describe('FloatingComments sidebar continuity', () => {
  let pinia: ReturnType<typeof createPinia>;
  let commentsStore: ReturnType<typeof useCommentsStore>;
  let superdocStore: ReturnType<typeof useSuperdocStore>;
  let parent: HTMLElement;
  let restoreRect: (() => void) | undefined;
  let outerScrollTop = 0;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    commentsStore = useCommentsStore();
    superdocStore = useSuperdocStore();
    superdocStore.documents = [
      {
        id: 'doc-1',
        type: DOCX_TYPE,
        isReady: true,
        pageContainers: [],
        getEditor: () => null,
        getDocumentRuntime: () => null,
      },
    ];

    vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);
    parent = document.createElement('div');
    document.body.appendChild(parent);
    outerScrollTop = 0;

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this === parent || this.classList?.contains('section-wrapper')) return makeRect(-outerScrollTop, 600);
        const placeholder = this.classList?.contains('comment-placeholder')
          ? this
          : this.closest<HTMLElement>('.comment-placeholder');
        if (placeholder) {
          const layoutTop = Number.parseFloat(placeholder.style.top) || 0;
          return makeRect(
            layoutTop + readTranslateY(placeholder.closest<HTMLElement>('.sidebar-container')) - outerScrollTop,
          );
        }
        return makeRect(0);
      });
    restoreRect = () => rectSpy.mockRestore();
  });

  afterEach(() => {
    restoreRect?.();
    parent?.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const mountSidebar = async (
    rows: { id: string; top: number }[],
    {
      tracked = true,
      commentDialogStub = true,
      attachTo = document.body,
    }: { tracked?: boolean; commentDialogStub?: boolean | Component; attachTo?: HTMLElement } = {},
  ) => {
    commentsStore.commentsList = rows.map(({ id }) => (tracked ? makeTrackedChange(id) : makeComment(id)));
    commentsStore.editorCommentPositions = Object.fromEntries(rows.map(({ id, top }) => [id, makePosition(id, top)]));

    const wrapper = mount(FloatingComments, {
      attachTo,
      props: {
        currentDocument: superdocStore.documents[0],
        parent,
      },
      global: {
        stubs: { CommentDialog: commentDialogStub },
      },
    });
    await settleLayout();
    return wrapper;
  };

  it('publishes caret activation from an empty committed presentation and consumes its resolved thread (SD-10966)', async () => {
    const root = useComment({ commentId: '0', fileId: 'doc-1', commentText: 'Synthetic root', resolvedTime: 1 });
    const reply = useComment({
      commentId: '1',
      parentCommentId: '0',
      fileId: 'doc-1',
      commentText: 'Synthetic reply',
      resolvedTime: 1,
    });
    commentsStore.setV2CommentsAdapter(makeV2CommentsAdapter());
    commentsStore.commentsList = [root, reply];
    commentsStore.editorCommentPositions = { '0': makePosition('0', 9000) };
    const updateContext = vi.fn();
    const publish = (version: number, instances: ReviewInstance[]) => {
      commentsStore.committedReviewPresentations = {
        'doc-1': {
          epoch: 'e',
          coordinate: { documentEpoch: 'e', mountId: 'm', commitSequence: 1, reviewVersion: version },
          version,
          baseVersion: version - 1,
          unchanged: false,
          rowVersions: { '0': 1, '1': 1 },
          groupOrder: { open: [], resolved: ['0', '1'] },
          instances,
          readPaintOrigin: () => ({ top: 0, left: 0 }),
          updateContext,
        },
      };
    };
    publish(1, []);
    const wrapper = mount(FloatingComments, {
      attachTo: document.body,
      props: { currentDocument: superdocStore.documents[0], parent },
      global: {
        config: {
          globalProperties: {
            $pinia: pinia,
            $superdoc: {
              config: { role: 'editor', user: { id: 'synthetic-reviewer' }, modules: {} },
              activeEditor: null,
              users: [],
              on() {},
              off() {},
            },
          },
        },
        stubs: { CommentInput: true, Avatar: true, InternalDropdown: true },
      },
    });
    try {
      await settleLayout();
      expect(wrapper.find('.comments-dialog').exists()).toBe(false);
      commentsStore.setActiveCommentFromCaret('doc-1', ['0', '1']);
      await settleLayout();
      expect(updateContext).toHaveBeenCalledWith(
        expect.objectContaining({ activeThreadId: '0' }),
        expect.any(Function),
      );
      expect(wrapper.find('.comments-dialog').exists()).toBe(false);
      publish(2, [
        {
          id: '0',
          rowId: '0',
          threadId: '0',
          pageIndex: 0,
          positionKey: '0',
          positionEntry: { bounds: { top: 75, bottom: 95 } },
          anchorTop: 75,
          anchorBottom: 95,
          top: 75,
          height: 110,
          isPrimary: true,
          isOffscreenReviewCard: false,
          mount: true,
        },
      ]);
      await settleLayout();
      expect(wrapper.findAll('.conversation-item')).toHaveLength(2);
      expect(wrapper.get('[data-comment-id="0"]').attributes('style')).toContain('top: 75px');
      expect(commentsStore.committedReviewPresentations['doc-1']?.groupOrder.resolved).toContain('0');
      commentsStore.setActiveCommentFromCaret('doc-1', []);
      await settleLayout();
      expect(updateContext).toHaveBeenLastCalledWith(
        expect.objectContaining({ activeThreadId: null }),
        expect.any(Function),
      );
      publish(3, []);
      await settleLayout();
      expect(wrapper.find('.comments-dialog').exists()).toBe(false);
      expect(commentsStore.commentsList).toHaveLength(2);
    } finally {
      wrapper.unmount();
    }
  });

  it('keeps unchanged committed review cards on the same props across republished presentations', async () => {
    const seen: { id: unknown; entry: unknown }[] = [];
    const DialogProbe = defineComponent({
      props: [
        'comment',
        'floatingInstanceId',
        'floatingPageIndex',
        'floatingPositionEntry',
        'isFloatingInstanceActive',
        'parent',
      ],
      setup(props) {
        onBeforeUpdate(() => seen.push({ id: props.floatingInstanceId, entry: props.floatingPositionEntry }));
        return () => h('div', { class: 'comments-dialog' });
      },
    });
    const instance = (id: string, top: number, entryTop: number): ReviewInstance => ({
      id,
      rowId: id,
      threadId: id,
      pageIndex: 0,
      positionKey: id,
      positionEntry: makePosition(id, entryTop),
      anchorTop: entryTop,
      anchorBottom: entryTop + 20,
      top,
      height: 110,
      isPrimary: true,
      isOffscreenReviewCard: false,
      mount: true,
    });
    const publish = (version: number, instances: ReviewInstance[]) => {
      commentsStore.committedReviewPresentations = {
        'doc-1': {
          epoch: 'e',
          coordinate: { documentEpoch: 'e', mountId: 'm', commitSequence: 1, reviewVersion: version },
          version,
          baseVersion: version - 1,
          unchanged: false,
          rowVersions: { 'tc-a': 1, 'tc-b': 1 },
          groupOrder: { open: ['tc-a', 'tc-b'], resolved: [] },
          updateContext: () => {},
          instances,
        },
      };
    };
    publish(1, [instance('tc-a', 10, 10), instance('tc-b', 200, 200)]);
    const wrapper = await mountSidebar(
      [
        { id: 'tc-a', top: 10 },
        { id: 'tc-b', top: 200 },
      ],
      { commentDialogStub: DialogProbe },
    );
    try {
      seen.length = 0;
      publish(2, [instance('tc-a', 10, 10), instance('tc-b', 240, 240)]);
      await settleLayout();
      expect(seen.filter((entry) => entry.id === 'tc-a')).toEqual([]);
      expect(seen.filter((entry) => entry.id === 'tc-b').length).toBeGreaterThan(0);
      expect(wrapper.find('[data-comment-id="tc-b"]').attributes('style')).toContain('top: 240px');
    } finally {
      wrapper.unmount();
    }
  });

  const metrics = (scale = 1): PageMetricsSnapshot =>
    ({
      documentId: 'doc-1',
      pages: [816, 1056, 816].map((widthPx, pageIndex) => ({ pageIndex, base: { widthPx } })),
      widestPageWidthPx: 1056,
      zoom: { scale },
    }) as PageMetricsSnapshot;

  const metricsHandle = (initial = metrics()) => {
    const listeners = new Set<(snapshot: PageMetricsSnapshot) => void>();
    const unsubscribe = vi.fn();
    const handle: PageMetricsHandle = {
      getSnapshot: vi.fn(() => initial),
      subscribe: vi.fn((listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
          unsubscribe();
        };
      }),
      setZoom: vi.fn(),
      scrollToPage: vi.fn(() => true),
      pageIndexForBodyTarget: vi.fn(() => null),
      revealBodyTarget: vi.fn(),
    };
    return {
      handle,
      unsubscribe,
      emit: (snapshot: PageMetricsSnapshot) => {
        for (const listener of listeners) listener(snapshot);
      },
    };
  };

  const publishPageInstances = () => {
    commentsStore.committedReviewPresentations = {
      'doc-1': {
        epoch: 'e',
        coordinate: { documentEpoch: 'e', mountId: 'm', commitSequence: 1, reviewVersion: 1 },
        version: 1,
        baseVersion: 0,
        unchanged: false,
        rowVersions: { 'c-a': 1, 'c-b': 1, 'c-c': 1 },
        groupOrder: { open: ['c-a', 'c-b', 'c-c'], resolved: [] },
        updateContext: () => {},
        instances: ['c-a', 'c-b', 'c-c'].map((id, pageIndex) => ({
          id,
          rowId: id,
          threadId: id,
          positionKey: id,
          pageIndex,
          anchorTop: 20 + pageIndex * 150,
          anchorBottom: 40 + pageIndex * 150,
          top: 20 + pageIndex * 150,
          height: 110,
          isPrimary: true,
          isOffscreenReviewCard: false,
          mount: true,
          positionEntry: makePosition(id, 20 + pageIndex * 150),
        })),
      },
    };
  };

  it('places each committed card by its anchor page and updates zoom without remounting dialogs (SD-8406)', async () => {
    const source = metricsHandle();
    superdocStore.documents[0].getEditor = () =>
      ({ pageMetrics: source.handle }) as ReturnType<NonNullable<RuntimeDocument['getEditor']>>;
    publishPageInstances();
    const wrapper = await mountSidebar(
      ['c-a', 'c-b', 'c-c'].map((id, pageIndex) => ({ id, top: 20 + pageIndex * 150 })),
      { tracked: false },
    );
    try {
      const cards = wrapper.findAll('.comment-placeholder');
      const dialogs = wrapper.findAllComponents({ name: 'CommentDialog' }).map((dialog) => dialog.vm);
      expect(dialogs).toHaveLength(3);
      expect(cards.map((card) => (card.element as HTMLElement).style.left)).toEqual(['-120px', '0px', '-120px']);
      expect(source.handle.subscribe).toHaveBeenCalledTimes(1);
      const tops = cards.map((card) => (card.element as HTMLElement).style.top);
      source.emit(metrics(0.75));
      await settleLayout();
      expect(cards.map((card) => (card.element as HTMLElement).style.left)).toEqual(['-90px', '0px', '-90px']);
      expect(cards.map((card) => (card.element as HTMLElement).style.top)).toEqual(tops);
      expect(wrapper.findAllComponents({ name: 'CommentDialog' }).map((dialog) => dialog.vm)).toEqual(dialogs);
      expect(source.handle.subscribe).toHaveBeenCalledTimes(1);
      expect(wrapper.find('.sidebar-container').attributes('style')).not.toContain('translateX');
    } finally {
      wrapper.unmount();
    }
    expect(source.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('takes an initial snapshot when the per-document editor arrives and cleans up replacement handles (SD-8406)', async () => {
    const first = metricsHandle();
    const second = metricsHandle(metrics(0.25));
    const editor = shallowRef<ReturnType<NonNullable<RuntimeDocument['getEditor']>>>(null);
    superdocStore.documents[0].getEditor = () => editor.value;
    publishPageInstances();
    const wrapper = await mountSidebar(
      ['c-a', 'c-b', 'c-c'].map((id) => ({ id, top: 20 })),
      { tracked: false },
    );
    const left = () => (wrapper.get('[data-comment-id="c-a"]').element as HTMLElement).style.left;
    try {
      expect(left()).toBe('0px');
      editor.value = { pageMetrics: first.handle } as NonNullable<typeof editor.value>;
      await settleLayout();
      expect(left()).toBe('-120px');
      editor.value = { pageMetrics: second.handle } as NonNullable<typeof editor.value>;
      await settleLayout();
      expect(first.unsubscribe).toHaveBeenCalledTimes(1);
      expect(left()).toBe('-30px');
      first.emit(metrics(2));
      await settleLayout();
      expect(left()).toBe('-30px');
      await wrapper.setProps({ currentDocument: { id: 'doc-2', type: DOCX_TYPE } });
      expect(second.unsubscribe).toHaveBeenCalledTimes(1);
      expect(wrapper.find('[data-comment-id="c-a"]').exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it.each([false, true])(
    'keeps the pending composer beside its selected page (worker presentation: %s)',
    async (committed) => {
      const source = metricsHandle();
      superdocStore.documents[0].getEditor = () =>
        ({ pageMetrics: source.handle }) as ReturnType<NonNullable<RuntimeDocument['getEditor']>>;
      if (committed) publishPageInstances();
      const updateContext = vi.fn();
      if (committed) commentsStore.committedReviewPresentations['doc-1']!.updateContext = updateContext;
      const wrapper = await mountSidebar([{ id: 'c-a', top: 20 }], { tracked: false });
      try {
        commentsStore.pendingComment = makeComment('draft');
        commentsStore.editorCommentPositions.pending = { ...makePosition('pending', 200), pageIndex: 0 };
        await settleLayout();
        if (committed) {
          const input = updateContext.mock.lastCall?.[0];
          expect(input.pending).toMatchObject({ anchorTop: 200, pageIndex: 0 });
          const presentation = commentsStore.committedReviewPresentations['doc-1']!;
          commentsStore.committedReviewPresentations = {
            'doc-1': {
              ...presentation,
              instances: [
                ...presentation.instances,
                {
                  id: 'pending',
                  rowId: 'pending',
                  threadId: 'pending',
                  pageIndex: input.pending.pageIndex,
                  positionKey: null,
                  positionEntry: null,
                  anchorTop: 200,
                  anchorBottom: 200,
                  top: 200,
                  height: 110,
                  isPrimary: true,
                  isOffscreenReviewCard: false,
                  mount: true,
                },
              ],
            },
          };
          await settleLayout();
        }
        const composer = wrapper.get('[data-comment-id="pending"]').element as HTMLElement;
        expect(130 + parseFloat(composer.style.left)).toBe(10);
        expect(composer.dataset.commentPageIndex).toBe('0');
        const top = composer.style.top;
        source.emit(metrics(0.75));
        await settleLayout();
        expect(composer.style.left).toBe('-90px');
        outerScrollTop = 180;
        window.dispatchEvent(new Event('resize'));
        await settleLayout();
        expect(composer.style.left).toBe('-90px');
        expect(composer.style.top).toBe(top);
      } finally {
        wrapper.unmount();
      }
    },
  );

  it('clears neighboring paper after packed height and zoom updates using its own document origin (SD-8406 R1)', async () => {
    const snapshot = (scale: number) => {
      const value = metrics(scale);
      value.pages.forEach((page, index) => {
        page.viewport = {
          xPx: 0,
          yPx: [0, 1080, 1920][index] * scale,
          widthPx: page.base.widthPx * scale,
          heightPx: (index === 1 ? 816 : 1056) * scale,
        };
      });
      return value;
    };
    const source = metricsHandle(snapshot(0.25));
    superdocStore.documents[0].getEditor = () =>
      ({ pageMetrics: source.handle }) as ReturnType<NonNullable<RuntimeDocument['getEditor']>>;
    publishPageInstances();
    const presentation = commentsStore.committedReviewPresentations['doc-1']!;
    presentation.readPaintOrigin = () => ({ left: 0, top: 200 - outerScrollTop });
    presentation.instances = [{ ...presentation.instances[0], top: 448, height: 20 }];
    const publishHeight = (height: number) => {
      commentsStore.committedReviewPresentations = {
        'doc-1': { ...presentation, instances: [{ ...presentation.instances[0], height }] },
      };
    };
    const wrapper = await mountSidebar([{ id: 'c-a', top: 20 }], { tracked: false });
    const left = () => (wrapper.get('.comment-placeholder').element as HTMLElement).style.left;
    try {
      const dialog = wrapper.findComponent({ name: 'CommentDialog' }).vm;
      expect(left()).toBe('-30px');
      publishHeight(134);
      await settleLayout();
      expect(left()).toBe('0px');
      expect(wrapper.get('.comment-placeholder').attributes('data-comment-page-index')).toBe('0');
      expect((wrapper.get('.comment-placeholder').element as HTMLElement).style.top).toBe('448px');
      outerScrollTop = 180;
      window.dispatchEvent(new Event('resize'));
      await settleLayout();
      expect(left()).toBe('0px');
      source.emit(snapshot(0.75));
      await settleLayout();
      expect(left()).toBe('-90px');
      source.emit(snapshot(0.25));
      await settleLayout();
      expect(left()).toBe('0px');
      publishHeight(20);
      await settleLayout();
      expect(left()).toBe('-30px');
      expect(wrapper.findComponent({ name: 'CommentDialog' }).vm).toBe(dialog);
    } finally {
      wrapper.unmount();
    }
    expect(source.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it.each(['application/pdf', 'web'])('preserves %s placement and releases unused metrics (SD-8406)', async (mode) => {
    const source = metricsHandle();
    superdocStore.documents[0].getEditor = () =>
      ({ pageMetrics: source.handle }) as ReturnType<NonNullable<RuntimeDocument['getEditor']>>;
    publishPageInstances();
    const wrapper = await mountSidebar(
      ['c-a', 'c-b', 'c-c'].map((id) => ({ id, top: 20 })),
      { tracked: false },
    );
    try {
      if (mode === 'web') await wrapper.setProps({ isWebLayout: true });
      else await wrapper.setProps({ currentDocument: { ...superdocStore.documents[0], type: mode } });
      expect((wrapper.get('[data-comment-id="c-a"]').element as HTMLElement).style.left).toBe('0px');
      expect(source.unsubscribe).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.unmount();
    }
  });

  it('keeps legacy collision packing while using anchor page identity and falling back for missing pages (SD-8406)', async () => {
    const source = metricsHandle();
    superdocStore.documents[0].getEditor = () =>
      ({ pageMetrics: source.handle }) as ReturnType<NonNullable<RuntimeDocument['getEditor']>>;
    const wrapper = await mountSidebar(
      [
        { id: 'c-a', top: 20 },
        { id: 'c-b', top: 30 },
      ],
      { tracked: false },
    );
    try {
      commentsStore.commentsList[1].selection.page = 0;
      commentsStore.editorCommentPositions = {
        'c-a': { ...makePosition('c-a', 20), pageIndex: 0 },
        'c-b': makePosition('c-b', 30),
      };
      await settleLayout();
      const a = wrapper.get('[data-comment-thread-id="c-a"]').element as HTMLElement;
      const b = wrapper.get('[data-comment-thread-id="c-b"]').element as HTMLElement;
      expect(a.style.left).toBe('-120px');
      expect(b.style.left).toBe('0px');
      expect(parseFloat(b.style.top)).toBeGreaterThanOrEqual(parseFloat(a.style.top) + 125);
      const tops = [a.style.top, b.style.top];
      source.emit(metrics(0.75));
      await settleLayout();
      expect(a.style.left).toBe('-90px');
      expect([a.style.top, b.style.top]).toEqual(tops);
    } finally {
      wrapper.unmount();
    }
  });
});
