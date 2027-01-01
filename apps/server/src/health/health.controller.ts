import { Controller, Get, Header, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import type { Migrations } from '../database/migrations.ts';
import { isMigrated } from '../database/migrator.ts';
import { ProblemException } from '../http/problem.ts';
import { describeError } from '../log.ts';
import { Metrics } from '../metrics/metrics.ts';
import type { MailConfiguration } from '../config.ts';
import { needsOf } from '../needs.ts';
import { DATABASE, MAIL, MIGRATIONS } from '../tokens.ts';
import { Readiness } from './readiness.ts';

interface Health {
  readonly status: 'ok';
}

interface HealthNeeds {
  readonly database: Database;
  readonly migrations: Migrations;
  readonly readiness: Readiness;
  readonly metricsOfInstance: Metrics;
  readonly mail: MailConfiguration | null;
}
export const healthNeeds = needsOf<HealthNeeds>('Health', {
  database: DATABASE,
  migrations: MIGRATIONS,
  readiness: Readiness,
  metricsOfInstance: Metrics,
  mail: MAIL,
});

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);
  private oldestOrderSeconds = 0;
  private oldestMailSeconds = 0;

  private readonly database: Database;
  private readonly migrations: Migrations;
  private readonly readiness: Readiness;
  private readonly metricsOfInstance: Metrics;
  private readonly mail: MailConfiguration | null;

  constructor(
    @healthNeeds.injected
    { database, migrations, readiness, metricsOfInstance, mail }: HealthNeeds,
  ) {
    this.database = database;
    this.migrations = migrations;
    this.readiness = readiness;
    this.metricsOfInstance = metricsOfInstance;
    this.mail = mail;
    metricsOfInstance.addGauge(
      'zukumi_oldest_deletion_seconds',
      'Age of the oldest deletion that is due and not done.',
      () => this.oldestOrderSeconds,
    );
    metricsOfInstance.addGauge(
      'zukumi_oldest_mail_seconds',
      'Age of the oldest mail that waits to be sent.',
      () => this.oldestMailSeconds,
    );
  }

  @Get('live')
  live(): Health {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(): Promise<Health> {
    if (!(await this.isReady())) throw new ProblemException('unavailable');
    return { status: 'ok' };
  }

  /** The entry answers nothing below this path to the outside. */
  @Get('metrics')
  @Header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
  async metrics(): Promise<string> {
    await Promise.all([this.readOldestOrder(), this.readOldestMail()]);
    return this.metricsOfInstance.render();
  }

  /**
   * Also accounts whose time has come, and periods nobody has checked for more than a day. Everything
   * else can still be measured without the database.
   */
  private async readOldestOrder(): Promise<void> {
    try {
      const { rows } = await sql<{ seconds: number }>`
        select coalesce(extract(epoch from now() - min(due_at)), 0)::float8 as seconds
        from (
          select min(ordered_at) as due_at from deletion_order
          where finished_at is null
            and (attempts > 0 or coalesce(next_attempt_at, ordered_at) <= now())
          union all
          select min(deletion_at) from account where deletion_at <= now()
          union all
          select max(at) + interval '1 day' from retention_run
        ) as due
      `.execute(this.database);
      this.oldestOrderSeconds = Math.max(0, rows[0]?.seconds ?? 0);
    } catch (error) {
      this.logger.warn('oldest deletion not read', describeError(error));
    }
  }

  /** Without a mail server, what waits from before does not count. */
  private async readOldestMail(): Promise<void> {
    if (this.mail === null) return;
    try {
      const { rows } = await sql<{ seconds: number }>`
        select coalesce(extract(epoch from now() - min(created_at)), 0)::float8 as seconds
        from outgoing_mail
      `.execute(this.database);
      this.oldestMailSeconds = Math.max(0, rows[0]?.seconds ?? 0);
    } catch (error) {
      this.logger.warn('oldest mail not read', describeError(error));
    }
  }

  private async isReady(): Promise<boolean> {
    if (!this.readiness.isAccepting) return false;
    try {
      return await isMigrated(this.database, this.migrations);
    } catch (error) {
      this.logger.warn('database not ready', describeError(error));
      return false;
    }
  }
}
