export interface DebouncedPass {
  id: string;
  delay: number;
  priority: number;
  execute: () => void | Promise<void>;
}

export class DebouncedPassManager {
  private passes: Map<string, DebouncedPass> = new Map();
  private timers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private pendingExecutions: Map<string, boolean> = new Map();

  register(pass: DebouncedPass): void {
    if (!pass.id || pass.delay < 0) {
      return;
    }

    this.passes.set(pass.id, pass);
  }

  trigger(passId: string): void {
    const pass = this.passes.get(passId);
    if (!pass) {
      return;
    }

    const existingTimer = this.timers.get(passId);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      void this.executePass(passId);
    }, pass.delay);

    this.timers.set(passId, timer);
    this.pendingExecutions.set(passId, true);
  }

  cancel(passId: string): void {
    const timer = this.timers.get(passId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(passId);
    }

    this.pendingExecutions.delete(passId);
  }

  cancelAll(): void {
    for (const [passId] of this.timers) {
      this.cancel(passId);
    }
  }

  isPending(passId: string): boolean {
    return this.pendingExecutions.get(passId) === true;
  }

  getPendingCount(): number {
    return this.pendingExecutions.size;
  }

  private async executePass(passId: string): Promise<void> {
    const pass = this.passes.get(passId);
    if (!pass) {
      return;
    }

    this.timers.delete(passId);
    this.pendingExecutions.delete(passId);

    try {
      await pass.execute();
    } catch (error) {
      if (typeof console !== 'undefined' && console.error) {
        console.error(`Error executing debounced pass "${passId}":`, error);
      }
    }
  }

  unregister(passId: string): void {
    this.cancel(passId);
    this.passes.delete(passId);
  }

  getRegisteredPasses(): string[] {
    return Array.from(this.passes.keys());
  }

  clear(): void {
    this.cancelAll();
    this.passes.clear();
  }

  getPass(passId: string): DebouncedPass | undefined {
    return this.passes.get(passId);
  }

  async flushAll(): Promise<void> {
    const pendingIds = Array.from(this.pendingExecutions.keys());

    const sortedIds = pendingIds.sort((a, b) => {
      const passA = this.passes.get(a);
      const passB = this.passes.get(b);
      if (!passA || !passB) return 0;
      return passB.priority - passA.priority;
    });

    for (const passId of sortedIds) {
      this.cancel(passId);
      await this.executePass(passId);
    }
  }

  async flush(passId: string): Promise<void> {
    if (this.isPending(passId)) {
      this.cancel(passId);
      await this.executePass(passId);
    }
  }
}
