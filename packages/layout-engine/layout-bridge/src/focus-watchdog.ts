export interface FocusWatchdogConfig {
  checkInterval: number;
  maxDriftCount: number;
  onDrift: (target: Element | null) => void;
  onRecovery: () => void;
}

const DEFAULT_CONFIG: Partial<FocusWatchdogConfig> = {
  checkInterval: 1000,
  maxDriftCount: 3,
};

export class FocusWatchdog {
  private config: FocusWatchdogConfig;
  private expectedFocusElement: HTMLElement | null = null;
  private driftCount: number = 0;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private running: boolean = false;

  constructor(config: FocusWatchdogConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config } as FocusWatchdogConfig;
  }

  setExpectedFocus(element: HTMLElement): void {
    this.expectedFocusElement = element;
  }

  start(): void {
    if (this.running) {
      return;
    }

    if (!this.expectedFocusElement) {
      console.warn('FocusWatchdog: Cannot start without expected focus element');
      return;
    }

    this.running = true;
    this.intervalId = setInterval(() => {
      this.check();
    }, this.config.checkInterval);

    console.log('FocusWatchdog: Started monitoring');
  }

  stop(): void {
    if (!this.running) {
      return;
    }

    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    this.running = false;
    console.log('FocusWatchdog: Stopped monitoring');
  }

  check(): boolean {
    if (!this.expectedFocusElement) {
      return true;
    }

    const activeElement = document.activeElement;
    const focusCorrect = activeElement === this.expectedFocusElement;

    if (!focusCorrect) {
      this.handleDrift(activeElement);
      return false;
    }

    return true;
  }

  getDriftCount(): number {
    return this.driftCount;
  }

  resetDriftCount(): void {
    this.driftCount = 0;
  }

  restoreFocus(): boolean {
    if (!this.expectedFocusElement) {
      return false;
    }

    try {
      this.expectedFocusElement.focus();

      const restored = document.activeElement === this.expectedFocusElement;

      if (restored) {
        console.log('FocusWatchdog: Focus restored successfully');
        this.config.onRecovery();
        return true;
      } else {
        console.warn('FocusWatchdog: Failed to restore focus');
        return false;
      }
    } catch (err) {
      console.error('FocusWatchdog: Error restoring focus:', err);
      return false;
    }
  }

  private handleDrift(target: Element | null): void {
    this.driftCount++;

    console.warn(
      `FocusWatchdog: Focus drift detected (${this.driftCount}/${this.config.maxDriftCount})`,
      'Target:',
      target,
    );

    this.config.onDrift(target);

    if (this.driftCount >= this.config.maxDriftCount) {
      console.warn('FocusWatchdog: Drift threshold reached, attempting recovery');
      this.restoreFocus();
      this.driftCount = 0;
    }
  }

  destroy(): void {
    this.stop();
    this.expectedFocusElement = null;
  }
}
