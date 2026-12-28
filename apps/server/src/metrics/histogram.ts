import { format, type Metric } from './metric.ts';

/** Upper bounds in seconds. The targets for collaboration lie between 0.1 and 0.25. */
const bounds = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.15, 0.25, 0.5, 1, 2.5, 5];

export class Histogram implements Metric {
  readonly type = 'histogram';
  private readonly buckets = bounds.map(() => 0);
  private count = 0;
  private sum = 0;

  readonly help: string;

  constructor(help: string) {
    this.help = help;
  }

  observe(milliseconds: number): void {
    const seconds = milliseconds / 1000;
    this.count += 1;
    this.sum += seconds;
    bounds.forEach((bound, index) => {
      if (seconds <= bound) this.buckets[index] = (this.buckets[index] ?? 0) + 1;
    });
  }

  lines(name: string): string[] {
    return [
      ...bounds.map(
        (bound, index) =>
          `${name}_bucket${format({ le: String(bound) })} ${String(this.buckets[index])}`,
      ),
      `${name}_bucket${format({ le: '+Inf' })} ${String(this.count)}`,
      `${name}_sum ${String(this.sum)}`,
      `${name}_count ${String(this.count)}`,
    ];
  }
}
