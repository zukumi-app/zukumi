import { Injectable } from '@nestjs/common';

type Labels = Readonly<Record<string, string>>;

/** Upper bounds in seconds. The targets for collaboration lie between 0.1 and 0.25. */
const bounds = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.15, 0.25, 0.5, 1, 2.5, 5];

interface Metric {
  readonly type: 'counter' | 'gauge' | 'histogram';
  readonly help: string;
  lines(name: string): string[];
}

export class Counter implements Metric {
  readonly type = 'counter';
  private readonly values = new Map<string, number>();

  constructor(readonly help: string) {}

  add(labels: Labels = {}, amount = 1): void {
    const key = format(labels);
    this.values.set(key, (this.values.get(key) ?? 0) + amount);
  }

  lines(name: string): string[] {
    return [...this.values].map(([labels, value]) => `${name}${labels} ${String(value)}`);
  }
}

export class Gauge implements Metric {
  readonly type = 'gauge';

  constructor(
    readonly help: string,
    private readonly read: () => number,
  ) {}

  lines(name: string): string[] {
    return [`${name} ${String(this.read())}`];
  }
}

export class Histogram implements Metric {
  readonly type = 'histogram';
  private readonly buckets = bounds.map(() => 0);
  private count = 0;
  private sum = 0;

  constructor(readonly help: string) {}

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

/** What the operation can observe. No label ever names a person, a board or a team. */
@Injectable()
export class Metrics {
  readonly saving = new Histogram('Time from receiving a change to its confirmation.');
  readonly lockWait = new Histogram('Time a writer waits for the lock of a board.');
  readonly lockHeld = new Histogram('Time a writer holds the lock of a board.');
  readonly distribution = new Histogram(
    'Time from the confirmation of a change to sending it to the others.',
  );
  readonly rejections = new Counter('Rejected transactions by reason.');
  readonly connectionsOpened = new Counter('Connections opened.');
  readonly connectionsClosed = new Counter('Connections closed by reason.');
  readonly ignoredMessages = new Counter('Messages of a kind this version does not know.');
  readonly failedReveals = new Counter('Rounds whose notes found no place in their area.');

  private readonly metrics = new Map<string, Metric>([
    ['zukumi_saving_seconds', this.saving],
    ['zukumi_lock_wait_seconds', this.lockWait],
    ['zukumi_lock_held_seconds', this.lockHeld],
    ['zukumi_distribution_seconds', this.distribution],
    ['zukumi_rejections_total', this.rejections],
    ['zukumi_connections_opened_total', this.connectionsOpened],
    ['zukumi_connections_closed_total', this.connectionsClosed],
    ['zukumi_ignored_messages_total', this.ignoredMessages],
    ['zukumi_failed_reveals_total', this.failedReveals],
  ]);

  /** Adds a value that is read when somebody asks for it. */
  addGauge(name: string, help: string, read: () => number): void {
    this.metrics.set(name, new Gauge(help, read));
  }

  /** Text format of Prometheus. */
  render(): string {
    return [...this.metrics]
      .flatMap(([name, metric]) => [
        `# HELP ${name} ${metric.help}`,
        `# TYPE ${name} ${metric.type}`,
        ...metric.lines(name),
      ])
      .join('\n')
      .concat('\n');
  }
}

/** Values are fixed words of this program, so they need no escaping. */
function format(labels: Labels): string {
  const pairs = Object.entries(labels).map(([name, value]) => `${name}="${value}"`);
  return pairs.length === 0 ? '' : `{${pairs.join(',')}}`;
}
