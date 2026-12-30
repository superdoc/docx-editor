export type FallbackReason = 'error' | 'latency' | 'budget_exceeded' | 'manual';

export interface SafetyConfig {
  maxConsecutiveErrors: number;
  maxLayoutDuration: number;
  maxCursorLatency: number;
  cooldownPeriod: number;
}

const MAX_CONSECUTIVE_ERRORS = 3;

const MAX_LAYOUT_DURATION_MS = 100;

const MAX_CURSOR_LATENCY_MS = 5;

const COOLDOWN_PERIOD_MS = 5000;

const DEFAULT_CONFIG: SafetyConfig = {
  maxConsecutiveErrors: MAX_CONSECUTIVE_ERRORS,
  maxLayoutDuration: MAX_LAYOUT_DURATION_MS,
  maxCursorLatency: MAX_CURSOR_LATENCY_MS,
  cooldownPeriod: COOLDOWN_PERIOD_MS,
};

export class SafetyNet {
  private config: SafetyConfig;
  private errorCount: number = 0;
  private fallbackActive: boolean = false;
  private fallbackReason: FallbackReason | null = null;
  private cooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private onFallback: ((reason: FallbackReason) => void) | null = null;
  private onRecovery: (() => void) | null = null;

  constructor(config?: Partial<SafetyConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  recordError(error: Error): void {
    this.errorCount++;

    if (this.config.maxConsecutiveErrors > 0) {
      console.error(`SafetyNet: Error ${this.errorCount}/${this.config.maxConsecutiveErrors}:`, error.message);
    }

    if (this.errorCount >= this.config.maxConsecutiveErrors) {
      this.triggerFallback('error');
    }
  }

  recordLatency(metric: string, value: number): void {
    let exceeded = false;

    if (metric === 'layout' && value > this.config.maxLayoutDuration) {
      exceeded = true;
      console.warn(
        `SafetyNet: Layout duration ${value.toFixed(2)}ms exceeds budget ${this.config.maxLayoutDuration}ms`,
      );
    } else if (metric === 'cursor' && value > this.config.maxCursorLatency) {
      exceeded = true;
      console.warn(`SafetyNet: Cursor latency ${value.toFixed(2)}ms exceeds budget ${this.config.maxCursorLatency}ms`);
    }

    if (exceeded) {
      this.triggerFallback('latency');
    }
  }

  isFallbackActive(): boolean {
    return this.fallbackActive;
  }

  getFallbackReason(): FallbackReason | null {
    return this.fallbackReason;
  }

  triggerFallback(reason: FallbackReason): void {
    if (this.fallbackActive) {
      return;
    }

    this.fallbackActive = true;
    this.fallbackReason = reason;

    console.warn(`SafetyNet: Triggering fallback (reason: ${reason})`);

    if (this.onFallback) {
      this.onFallback(reason);
    }

    this.scheduleRecovery();
  }

  attemptRecovery(): boolean {
    if (!this.fallbackActive) {
      return true;
    }

    if (this.cooldownTimer !== null) {
      return false;
    }

    console.log('SafetyNet: Attempting recovery from fallback');

    this.fallbackActive = false;
    this.fallbackReason = null;
    this.errorCount = 0;

    if (this.onRecovery) {
      this.onRecovery();
    }

    return true;
  }

  setFallbackHandler(handler: (reason: FallbackReason) => void): void {
    this.onFallback = handler;
  }

  setRecoveryHandler(handler: () => void): void {
    this.onRecovery = handler;
  }

  reset(): void {
    this.errorCount = 0;
  }

  private scheduleRecovery(): void {
    if (this.cooldownTimer !== null) {
      clearTimeout(this.cooldownTimer);
    }

    this.cooldownTimer = setTimeout(() => {
      this.cooldownTimer = null;
      this.attemptRecovery();
    }, this.config.cooldownPeriod);
  }

  destroy(): void {
    if (this.cooldownTimer !== null) {
      clearTimeout(this.cooldownTimer);
      this.cooldownTimer = null;
    }
  }
}
