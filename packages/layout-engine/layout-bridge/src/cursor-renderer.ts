const DEFAULT_CURSOR_BLINK_RATE_MS = 530;

export interface CursorRect {
  pageIndex: number;
  x: number;
  y: number;
  height: number;
  width?: number;
}

export interface CursorRendererOptions {
  container: HTMLElement;
  cursorWidth?: number;
  cursorColor?: string;
  blinkRate?: number;
  selectionColor?: string;
}

export class CursorRenderer {
  private container: HTMLElement;
  private cursorWidth: number;
  private cursorColor: string;
  private blinkRate: number;
  private selectionColor: string;

  private cursorElement: HTMLDivElement | null = null;
  private selectionElements: HTMLDivElement[] = [];
  private blinkInterval: ReturnType<typeof setInterval> | null = null;
  private isBlinkVisible: boolean = true;
  private isCursorVisible: boolean = true;

  constructor(options: CursorRendererOptions) {
    this.container = options.container;
    this.cursorWidth = options.cursorWidth ?? 2;
    this.cursorColor = options.cursorColor ?? 'black';
    this.blinkRate = options.blinkRate ?? DEFAULT_CURSOR_BLINK_RATE_MS;
    this.selectionColor = options.selectionColor ?? 'rgba(0, 123, 255, 0.3)';

    this.initializeCursorElement();
  }

  private initializeCursorElement(): void {
    this.cursorElement = document.createElement('div');
    this.cursorElement.style.position = 'absolute';
    this.cursorElement.style.width = `${this.cursorWidth}px`;
    this.cursorElement.style.backgroundColor = this.cursorColor;
    this.cursorElement.style.pointerEvents = 'none';
    this.cursorElement.style.zIndex = '1000';
    this.cursorElement.style.transition = 'none';
    this.cursorElement.setAttribute('data-cursor', 'true');
    this.container.appendChild(this.cursorElement);
  }

  render(rect: CursorRect | null): void {
    if (!this.cursorElement) {
      return;
    }

    if (!rect || !this.isCursorVisible) {
      this.cursorElement.style.display = 'none';
      return;
    }

    this.cursorElement.style.display = 'block';
    this.cursorElement.style.left = `${rect.x}px`;
    this.cursorElement.style.top = `${rect.y}px`;
    this.cursorElement.style.height = `${rect.height}px`;

    this.resetBlink();
  }

  renderSelection(rects: CursorRect[]): void {
    while (this.selectionElements.length > rects.length) {
      const elem = this.selectionElements.pop();
      if (elem && elem.parentNode) {
        elem.parentNode.removeChild(elem);
      }
    }

    while (this.selectionElements.length < rects.length) {
      const elem = document.createElement('div');
      elem.style.position = 'absolute';
      elem.style.backgroundColor = this.selectionColor;
      elem.style.pointerEvents = 'none';
      elem.style.zIndex = '999';
      elem.setAttribute('data-selection', 'true');
      this.container.appendChild(elem);
      this.selectionElements.push(elem);
    }

    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      const elem = this.selectionElements[i];

      elem.style.left = `${rect.x}px`;
      elem.style.top = `${rect.y}px`;
      const width = rect.width ?? this.cursorWidth;
      elem.style.width = `${Math.max(1, width)}px`;
      elem.style.height = `${rect.height}px`;
    }
  }

  setVisible(visible: boolean): void {
    this.isCursorVisible = visible;

    if (!this.cursorElement) {
      return;
    }

    if (!visible) {
      this.cursorElement.style.display = 'none';
      this.stopBlink();
    } else {
      this.cursorElement.style.display = 'block';
      this.startBlink();
    }
  }

  startBlink(): void {
    if (this.blinkInterval !== null) {
      return;
    }

    this.isBlinkVisible = true;
    this.updateBlinkState();

    this.blinkInterval = setInterval(() => {
      this.isBlinkVisible = !this.isBlinkVisible;
      this.updateBlinkState();
    }, this.blinkRate);
  }

  stopBlink(): void {
    if (this.blinkInterval !== null) {
      clearInterval(this.blinkInterval);
      this.blinkInterval = null;
    }

    this.isBlinkVisible = true;
    this.updateBlinkState();
  }

  private resetBlink(): void {
    if (this.blinkInterval !== null) {
      this.stopBlink();
      this.startBlink();
    }
  }

  private updateBlinkState(): void {
    if (!this.cursorElement) {
      return;
    }

    this.cursorElement.style.opacity = this.isBlinkVisible ? '1' : '0';
  }

  setCursorColor(color: string): void {
    this.cursorColor = color;
    if (this.cursorElement) {
      this.cursorElement.style.backgroundColor = color;
    }
  }

  setSelectionColor(color: string): void {
    this.selectionColor = color;
    for (const elem of this.selectionElements) {
      elem.style.backgroundColor = color;
    }
  }

  setCursorWidth(width: number): void {
    this.cursorWidth = width;
    if (this.cursorElement) {
      this.cursorElement.style.width = `${width}px`;
    }
  }

  setBlinkRate(rate: number): void {
    this.blinkRate = rate;

    if (this.blinkInterval !== null) {
      this.stopBlink();
      this.startBlink();
    }
  }

  destroy(): void {
    this.stopBlink();

    if (this.cursorElement && this.cursorElement.parentNode) {
      this.cursorElement.parentNode.removeChild(this.cursorElement);
      this.cursorElement = null;
    }

    for (const elem of this.selectionElements) {
      if (elem.parentNode) {
        elem.parentNode.removeChild(elem);
      }
    }
    this.selectionElements = [];
  }

  isVisible(): boolean {
    return this.isCursorVisible;
  }

  isBlinking(): boolean {
    return this.blinkInterval !== null;
  }

  getCurrentPosition(): { x: number; y: number; height: number } | null {
    if (!this.cursorElement || this.cursorElement.style.display === 'none') {
      return null;
    }

    return {
      x: parseFloat(this.cursorElement.style.left) || 0,
      y: parseFloat(this.cursorElement.style.top) || 0,
      height: parseFloat(this.cursorElement.style.height) || 0,
    };
  }

  getSelectionCount(): number {
    return this.selectionElements.length;
  }
}
