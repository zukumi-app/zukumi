import type { Metric } from './metric.ts';

export class Gauge implements Metric {
  readonly type = 'gauge';

  readonly help: string;
  private readonly read: () => number;

  constructor(help: string, read: () => number) {
    this.help = help;
    this.read = read;
  }

  lines(name: string): string[] {
    return [`${name} ${String(this.read())}`];
  }
}
