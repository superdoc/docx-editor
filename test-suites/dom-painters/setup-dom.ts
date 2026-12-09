import { afterAll } from 'bun:test';
import { Window } from 'happy-dom';

const window = new Window({
  url: 'http://localhost:3000',
  settings: { disableErrorCapturing: true },
});
Object.assign(globalThis, {
  window,
  document: window.document,
  navigator: window.navigator,
  location: window.location,
  HTMLElement: window.HTMLElement,
  HTMLCanvasElement: window.HTMLCanvasElement,
  HTMLImageElement: window.HTMLImageElement,
  HTMLDivElement: window.HTMLDivElement,
  HTMLSpanElement: window.HTMLSpanElement,
  HTMLInputElement: window.HTMLInputElement,
  SVGElement: window.SVGElement,
  Element: window.Element,
  Node: window.Node,
  Text: window.Text,
  DOMRect: window.DOMRect,
  MutationObserver: window.MutationObserver,
  CSS: window.CSS,
  MouseEvent: window.MouseEvent,
  KeyboardEvent: window.KeyboardEvent,
  PointerEvent: window.PointerEvent,
  Event: window.Event,
  CustomEvent: window.CustomEvent,
  DocumentFragment: window.DocumentFragment,
  DOMParser: window.DOMParser,
  Range: window.Range,
  NodeFilter: window.NodeFilter,
  getComputedStyle: window.getComputedStyle.bind(window),
});

afterAll(async () => {
  await window.happyDOM.abort();
  window.close();
});
