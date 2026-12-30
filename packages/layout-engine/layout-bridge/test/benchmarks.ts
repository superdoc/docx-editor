export interface BenchmarkResult {
  name: string;
  samples: number;
  min: number;
  max: number;
  avg: number;
  p50: number;
  p95: number;
  p99: number;
  passed: boolean;
  target: number;
}

export interface BenchmarkScenario {
  name: string;
  setup: () => Promise<void>;
  run: () => void | Promise<void>;
  teardown?: () => void;
  iterations: number;
  target: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];

  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;

  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export class TypingPerfBenchmark {
  private scenarios: BenchmarkScenario[] = [];
  private results: BenchmarkResult[] = [];

  registerStandardBenchmarks(): void {
    this.registerScenario({
      name: 'Cursor calculation (beginning)',
      setup: async () => {},
      run: () => {},
      iterations: 1000,
      target: 1,
    });

    this.registerScenario({
      name: 'Cursor calculation (middle)',
      setup: async () => {},
      run: () => {},
      iterations: 1000,
      target: 1,
    });

    this.registerScenario({
      name: 'Cursor calculation (end)',
      setup: async () => {},
      run: () => {},
      iterations: 1000,
      target: 1,
    });

    this.registerScenario({
      name: 'Selection calculation (small range)',
      setup: async () => {},
      run: () => {},
      iterations: 1000,
      target: 2,
    });

    this.registerScenario({
      name: 'Selection calculation (large range)',
      setup: async () => {},
      run: () => {},
      iterations: 1000,
      target: 2,
    });

    this.registerScenario({
      name: 'Local paragraph layout (small)',
      setup: async () => {},
      run: () => {},
      iterations: 100,
      target: 5,
    });

    this.registerScenario({
      name: 'Local paragraph layout (large)',
      setup: async () => {},
      run: () => {},
      iterations: 100,
      target: 5,
    });

    this.registerScenario({
      name: 'Font metrics cache lookup',
      setup: async () => {},
      run: () => {},
      iterations: 10000,
      target: 0.1,
    });

    this.registerScenario({
      name: 'Paragraph index lookup',
      setup: async () => {},
      run: () => {},
      iterations: 10000,
      target: 0.1,
    });

    this.registerScenario({
      name: 'Line cache lookup',
      setup: async () => {},
      run: () => {},
      iterations: 10000,
      target: 0.1,
    });
  }

  registerScenario(scenario: BenchmarkScenario): void {
    this.scenarios.push(scenario);
  }

  async runScenario(scenario: BenchmarkScenario): Promise<BenchmarkResult> {
    console.log(`Running benchmark: ${scenario.name}`);

    await scenario.setup();

    const warmupCount = Math.ceil(scenario.iterations * 0.1);
    for (let i = 0; i < warmupCount; i++) {
      await scenario.run();
    }

    const samples: number[] = [];
    for (let i = 0; i < scenario.iterations; i++) {
      const start = performance.now();
      await scenario.run();
      const duration = performance.now() - start;
      samples.push(duration);
    }

    if (scenario.teardown) {
      scenario.teardown();
    }

    const sorted = samples.sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);

    const result: BenchmarkResult = {
      name: scenario.name,
      samples: samples.length,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      avg: sum / sorted.length,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      passed: percentile(sorted, 0.95) < scenario.target,
      target: scenario.target,
    };

    console.log(`  ${result.passed ? '✓' : '✗'} P95: ${result.p95.toFixed(3)}ms (target: ${scenario.target}ms)`);

    return result;
  }

  async runAll(): Promise<BenchmarkResult[]> {
    this.results = [];

    for (const scenario of this.scenarios) {
      const result = await this.runScenario(scenario);
      this.results.push(result);
    }

    return this.results;
  }

  getResults(): BenchmarkResult[] {
    return this.results;
  }

  toMarkdown(): string {
    if (this.results.length === 0) {
      return 'No benchmark results available.';
    }

    const lines: string[] = [];

    lines.push('# Typing Performance Benchmarks\n');

    const passed = this.results.filter((r) => r.passed).length;
    const total = this.results.length;
    const passRate = ((passed / total) * 100).toFixed(1);

    lines.push(`**Summary**: ${passed}/${total} benchmarks passed (${passRate}%)\n`);

    lines.push('| Benchmark | Samples | Min | Avg | P50 | P95 | P99 | Max | Target | Pass |');
    lines.push('|-----------|---------|-----|-----|-----|-----|-----|-----|--------|------|');

    for (const result of this.results) {
      const status = result.passed ? '✓' : '✗';
      lines.push(
        `| ${result.name} | ${result.samples} | ${result.min.toFixed(3)} | ${result.avg.toFixed(3)} | ${result.p50.toFixed(3)} | ${result.p95.toFixed(3)} | ${result.p99.toFixed(3)} | ${result.max.toFixed(3)} | ${result.target.toFixed(3)} | ${status} |`,
      );
    }

    lines.push('');
    lines.push('*All times in milliseconds*');

    return lines.join('\n');
  }

  toJSON(): string {
    return JSON.stringify(this.results, null, 2);
  }

  clear(): void {
    this.scenarios = [];
    this.results = [];
  }
}
