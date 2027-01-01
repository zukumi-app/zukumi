import { Injectable } from '@nestjs/common';
import { Counter } from './counter.ts';
import { Gauge } from './gauge.ts';
import { Histogram } from './histogram.ts';
import type { Metric } from './metric.ts';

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
  readonly responses = new Counter('Answers to requests by outcome.');
  readonly failedReveals = new Counter('Rounds whose notes found no place in their area.');
  readonly providerChecks = new Counter('People checked with the identity provider by result.');
  readonly mails = new Counter('Mails by result.');

  private readonly metrics = new Map<string, Metric>([
    ['zukumi_saving_seconds', this.saving],
    ['zukumi_lock_wait_seconds', this.lockWait],
    ['zukumi_lock_held_seconds', this.lockHeld],
    ['zukumi_distribution_seconds', this.distribution],
    ['zukumi_rejections_total', this.rejections],
    ['zukumi_connections_opened_total', this.connectionsOpened],
    ['zukumi_connections_closed_total', this.connectionsClosed],
    ['zukumi_ignored_messages_total', this.ignoredMessages],
    ['zukumi_responses_total', this.responses],
    ['zukumi_failed_reveals_total', this.failedReveals],
    ['zukumi_provider_checks_total', this.providerChecks],
    ['zukumi_mails_total', this.mails],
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
