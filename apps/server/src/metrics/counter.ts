import { format, type Labels, type Metric } from './metric.ts';

export class Counter implements Metric {
  readonly type = 'counter';
  private readonly values = new Map<string, number>();

  readonly help: string;

  constructor(help: string) {
    this.help = help;
  }

  add(labels: Labels = {}, amount = 1): void {
    const key = format(labels);
    this.values.set(key, (this.values.get(key) ?? 0) + amount);
  }

  lines(name: string): string[] {
    return [...this.values].map(([labels, value]) => `${name}${labels} ${String(value)}`);
  }
}
