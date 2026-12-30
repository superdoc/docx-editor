import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { findEditorHost, measureContentWidth } from '../helpers/editor-container.js';

export function useEditorContainerWidth(superdocRoot: Readonly<Ref<HTMLElement | null>>) {
  const editorContainerWidth = ref(0);
  let observer: ResizeObserver | null = null;
  let observedHost: HTMLElement | null = null;

  const observeHost = (host: HTMLElement | null): void => {
    if (host === observedHost) return;
    if (observedHost) observer?.unobserve(observedHost);
    if (host) observer?.observe(host);
    observedHost = host;
  };

  const measureEditorHost = (): void => {
    const host = findEditorHost(superdocRoot.value);
    observeHost(host);
    const width = measureContentWidth(host);
    if (width > 0) editorContainerWidth.value = width;
  };

  onMounted(() => {
    const ResizeObserverClass = typeof window !== 'undefined' ? window.ResizeObserver : undefined;
    if (typeof ResizeObserverClass !== 'undefined') {
      observer = new ResizeObserverClass(() => measureEditorHost());
      if (superdocRoot.value) observer.observe(superdocRoot.value);
    }
    measureEditorHost();
  });
  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    observedHost = null;
  });

  return { editorContainerWidth };
}
