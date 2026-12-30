import type { RulerDefinition, RulerTick } from '@superdoc/common/helpers/ruler-core';

export const RULER_CLASS_NAMES = {
  ruler: 'superdoc-ruler',
  tick: 'superdoc-ruler-tick',
  tickMain: 'superdoc-ruler-tick--main',
  tickHalf: 'superdoc-ruler-tick--half',
  tickEighth: 'superdoc-ruler-tick--eighth',
  label: 'superdoc-ruler-label',
  handle: 'superdoc-ruler-handle',
  handleLeft: 'superdoc-ruler-handle--left',
  handleRight: 'superdoc-ruler-handle--right',
  indicator: 'superdoc-ruler-indicator',
} as const;

export type CreateRulerElementOptions = {
  definition: RulerDefinition;
  doc: Document;
  interactive?: boolean;
  onDragStart?: (side: 'left' | 'right', event: PointerEvent) => void;
  onDrag?: (side: 'left' | 'right', x: number, event: PointerEvent) => void;
  onDragEnd?: (side: 'left' | 'right', x: number, event: PointerEvent) => void;
};

export function createRulerElement(options: CreateRulerElementOptions): HTMLElement {
  const { definition, doc, interactive = false } = options;

  if (!Number.isFinite(definition.widthPx) || definition.widthPx <= 0) {
    console.warn(`[createRulerElement] Invalid ruler width: ${definition.widthPx}px. Using minimum width of 1px.`);
    definition.widthPx = Math.max(1, definition.widthPx || 1);
  }

  if (!definition.ticks || definition.ticks.length === 0) {
    console.warn('[createRulerElement] Ruler definition has no ticks. Ruler will be empty.');
  }

  const ruler = doc.createElement('div');
  ruler.className = RULER_CLASS_NAMES.ruler;
  ruler.style.cssText = `
    position: relative;
    width: ${definition.widthPx}px;
    height: ${definition.heightPx}px;
    display: flex;
    align-items: flex-end;
    box-sizing: border-box;
    user-select: none;
    pointer-events: ${interactive ? 'auto' : 'none'};
  `;

  for (const tick of definition.ticks) {
    const tickEl = createTickElement(tick, doc);
    ruler.appendChild(tickEl);
  }

  if (interactive) {
    const leftHandle = createHandleElement('left', definition.leftMarginPx, doc, options);
    const rightHandle = createHandleElement('right', definition.rightMarginPx, doc, options);
    ruler.appendChild(leftHandle);
    ruler.appendChild(rightHandle);
  }

  return ruler;
}

function createTickElement(tick: RulerTick, doc: Document): HTMLElement {
  const el = doc.createElement('div');

  const sizeClass =
    tick.size === 'main'
      ? RULER_CLASS_NAMES.tickMain
      : tick.size === 'half'
        ? RULER_CLASS_NAMES.tickHalf
        : RULER_CLASS_NAMES.tickEighth;

  el.className = `${RULER_CLASS_NAMES.tick} ${sizeClass}`;
  el.style.cssText = `
    position: absolute;
    left: ${tick.x}px;
    bottom: 0;
    width: 1px;
    height: ${tick.height};
    background-color: #666;
    pointer-events: none;
  `;

  if (tick.label !== undefined && tick.label !== 0) {
    const label = doc.createElement('span');
    label.className = RULER_CLASS_NAMES.label;
    label.textContent = String(tick.label);
    label.style.cssText = `
      position: absolute;
      top: -16px;
      left: -2px;
      font-size: 10px;
      color: #666;
      pointer-events: none;
      user-select: none;
    `;
    el.appendChild(label);
  }

  return el;
}

function createHandleElement(
  side: 'left' | 'right',
  x: number,
  doc: Document,
  options: CreateRulerElementOptions,
): HTMLElement {
  const handle = doc.createElement('div');
  const sideClass = side === 'left' ? RULER_CLASS_NAMES.handleLeft : RULER_CLASS_NAMES.handleRight;

  handle.className = `${RULER_CLASS_NAMES.handle} ${sideClass}`;
  handle.dataset.side = side;
  handle.style.cssText = `
    position: absolute;
    left: ${x}px;
    top: 0;
    width: 5px;
    height: 20px;
    margin-left: -2px;
    background-color: #ccc;
    border-radius: 4px 4px 0 0;
    cursor: grab;
    transition: background-color 150ms ease;
    z-index: 10;
  `;

  handle.addEventListener('mouseenter', () => {
    if (!handle.dataset.dragging) {
      handle.style.backgroundColor = 'rgba(37, 99, 235, 0.4)';
    }
  });
  handle.addEventListener('mouseleave', () => {
    if (!handle.dataset.dragging) {
      handle.style.backgroundColor = '#ccc';
    }
  });

  if (options.onDragStart || options.onDrag || options.onDragEnd) {
    setupHandleDrag(handle, side, options);
  }

  return handle;
}

function setupHandleDrag(handle: HTMLElement, side: 'left' | 'right', options: CreateRulerElementOptions): void {
  let offsetX = 0;

  const onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    handle.dataset.dragging = 'true';
    handle.style.backgroundColor = 'rgba(37, 99, 235, 0.4)';
    handle.style.cursor = 'grabbing';

    const rect = handle.getBoundingClientRect();
    offsetX = event.clientX - rect.left - rect.width / 2;

    handle.setPointerCapture(event.pointerId);
    options.onDragStart?.(side, event);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (handle.dataset.dragging !== 'true') return;

    const ruler = handle.parentElement;
    if (!ruler) return;

    const rulerRect = ruler.getBoundingClientRect();
    const newX = event.clientX - rulerRect.left - offsetX;

    options.onDrag?.(side, newX, event);
  };

  const onPointerUp = (event: PointerEvent) => {
    if (handle.dataset.dragging !== 'true') return;

    handle.dataset.dragging = '';
    handle.style.backgroundColor = '#ccc';
    handle.style.cursor = 'grab';
    handle.releasePointerCapture(event.pointerId);

    const ruler = handle.parentElement;
    if (!ruler) return;

    const rulerRect = ruler.getBoundingClientRect();
    const finalX = event.clientX - rulerRect.left - offsetX;

    options.onDragEnd?.(side, finalX, event);
  };

  handle.addEventListener('pointerdown', onPointerDown);
  handle.addEventListener('pointermove', onPointerMove);
  handle.addEventListener('pointerup', onPointerUp);
  handle.addEventListener('pointercancel', onPointerUp);
}

export function updateHandlePosition(ruler: HTMLElement, side: 'left' | 'right', x: number): void {
  const handle = ruler.querySelector(
    `.${side === 'left' ? RULER_CLASS_NAMES.handleLeft : RULER_CLASS_NAMES.handleRight}`,
  ) as HTMLElement | null;
  if (handle) {
    handle.style.left = `${x}px`;
  }
}

export function createIndicatorElement(doc: Document, height: number): HTMLElement {
  const indicator = doc.createElement('div');
  indicator.className = RULER_CLASS_NAMES.indicator;
  indicator.style.cssText = `
    position: absolute;
    top: 20px;
    width: 1px;
    height: ${height}px;
    background-color: #aaa;
    pointer-events: none;
    z-index: 100;
    display: none;
  `;
  return indicator;
}

export function updateIndicator(indicator: HTMLElement, visible: boolean, x?: number): void {
  indicator.style.display = visible ? 'block' : 'none';
  if (visible && x !== undefined) {
    indicator.style.left = `${x}px`;
  }
}
