export interface MetricSample {
  timestamp: number;
  value: number;
  context?: Record<string, unknown>;
}

export interface MetricSummary {
  count: number;
  min: number;
  max: number;
  avg: number;
  p50: number;
  p95: number;
  p99: number;
}

export interface TypingPerfMetrics {
  cursorUpdateLatency: MetricSample[];
  p0LayoutDuration: MetricSample[];
  p1LayoutDuration: MetricSample[];
  workerRoundTrip: MetricSample[];
  layoutStaleness: MetricSample[];
  geometryFallbackRate: MetricSample[];
  cacheMissRate: MetricSample[];
  droppedEvents: MetricSample[];
}

export interface BudgetViolation {
  metric: string;
  value: number;
  budget: number;
}

function calculateSummary(samples: MetricSample[]): MetricSummary {
  if (samples.length === 0) {
    return {
      count: 0,
      min: 0,
      max: 0,
      avg: 0,
      p50: 0,
      p95: 0,
      p99: 0,
    };
  }

  const values = samples.map((s) => s.value).sort((a, b) => a - b);
  const count = values.length;
  const sum = values.reduce((acc, v) => acc + v, 0);

  return {
    count,
    min: values[0],
    max: values[count - 1],
    avg: sum / count,
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99),
  };
}

function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];

  const index = (sortedValues.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;

  return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
}

export class PerformanceMetricsCollector {
  private metrics: TypingPerfMetrics;
  private maxSamples: number;
  private budgets: Partial<Record<keyof TypingPerfMetrics, number>>;

  constructor(budgets?: Partial<Record<keyof TypingPerfMetrics, number>>, maxSamples: number = 1000) {
    this.maxSamples = maxSamples;
    this.budgets = budgets || {};
    this.metrics = {
      cursorUpdateLatency: [],
      p0LayoutDuration: [],
      p1LayoutDuration: [],
      workerRoundTrip: [],
      layoutStaleness: [],
      geometryFallbackRate: [],
      cacheMissRate: [],
      droppedEvents: [],
    };
  }

  record(metric: keyof TypingPerfMetrics, value: number, context?: Record<string, unknown>): void {
    const sample: MetricSample = {
      timestamp: Date.now(),
      value,
      context,
    };

    this.metrics[metric].push(sample);

    if (this.metrics[metric].length > this.maxSamples) {
      this.metrics[metric].shift();
    }
  }

  startTimer(metric: keyof TypingPerfMetrics): () => void {
    const startTime = performance.now();
    return () => {
      const duration = performance.now() - startTime;
      this.record(metric, duration);
    };
  }

  getSummary(metric: keyof TypingPerfMetrics): MetricSummary {
    return calculateSummary(this.metrics[metric]);
  }

  getAllSummaries(): Record<keyof TypingPerfMetrics, MetricSummary> {
    return {
      cursorUpdateLatency: this.getSummary('cursorUpdateLatency'),
      p0LayoutDuration: this.getSummary('p0LayoutDuration'),
      p1LayoutDuration: this.getSummary('p1LayoutDuration'),
      workerRoundTrip: this.getSummary('workerRoundTrip'),
      layoutStaleness: this.getSummary('layoutStaleness'),
      geometryFallbackRate: this.getSummary('geometryFallbackRate'),
      cacheMissRate: this.getSummary('cacheMissRate'),
      droppedEvents: this.getSummary('droppedEvents'),
    };
  }

  checkBudgets(): BudgetViolation[] {
    const violations: BudgetViolation[] = [];

    for (const [metric, budget] of Object.entries(this.budgets)) {
      const summary = this.getSummary(metric as keyof TypingPerfMetrics);
      if (summary.count > 0 && summary.p95 > budget) {
        violations.push({
          metric,
          value: summary.p95,
          budget,
        });
      }
    }

    return violations;
  }

  export(): TypingPerfMetrics {
    return {
      cursorUpdateLatency: [...this.metrics.cursorUpdateLatency],
      p0LayoutDuration: [...this.metrics.p0LayoutDuration],
      p1LayoutDuration: [...this.metrics.p1LayoutDuration],
      workerRoundTrip: [...this.metrics.workerRoundTrip],
      layoutStaleness: [...this.metrics.layoutStaleness],
      geometryFallbackRate: [...this.metrics.geometryFallbackRate],
      cacheMissRate: [...this.metrics.cacheMissRate],
      droppedEvents: [...this.metrics.droppedEvents],
    };
  }

  clear(): void {
    for (const metric of Object.keys(this.metrics) as Array<keyof TypingPerfMetrics>) {
      this.metrics[metric] = [];
    }
  }
}

export const perfMetrics = new PerformanceMetricsCollector({
  cursorUpdateLatency: 2,
  p0LayoutDuration: 5,
  p1LayoutDuration: 50,
  workerRoundTrip: 10,
  layoutStaleness: 100,
});
