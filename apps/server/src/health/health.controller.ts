import { Controller, Get, Header, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import type { Migrations } from '../database/migrations.ts';
import { isMigrated } from '../database/migrator.ts';
import { ProblemException } from '../http/problem.ts';
import { describeError } from '../log.ts';
import { Metrics } from '../metrics/metrics.ts';
import { DATABASE, MIGRATIONS } from '../tokens.ts';
import { Readiness } from './readiness.ts';
import { Inject } from '../inject.ts';

interface Health {
  readonly status: 'ok';
}

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);
  private oldestOrderSeconds = 0;

  private readonly database: Database;
  private readonly migrations: Migrations;
  private readonly readiness: Readiness;
  private readonly metricsOfInstance: Metrics;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(MIGRATIONS) migrations: Migrations,
    @Inject(Readiness) readiness: Readiness,
    @Inject(Metrics) metricsOfInstance: Metrics,
  ) {
    this.database = database;
    this.migrations = migrations;
    this.readiness = readiness;
    this.metricsOfInstance = metricsOfInstance;
    metricsOfInstance.addGauge(
      'zukumi_oldest_deletion_seconds',
      'Age of the oldest deletion that is due and not done.',
      () => this.oldestOrderSeconds,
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
    await this.readOldestOrder();
    return this.metricsOfInstance.render();
  }

  /** Everything else can still be measured without the database. */
  private async readOldestOrder(): Promise<void> {
    try {
      const { rows } = await sql<{ seconds: number }>`
        select coalesce(extract(epoch from now() - min(ordered_at)), 0)::float8 as seconds
        from deletion_order
        where finished_at is null
          and (attempts > 0 or coalesce(next_attempt_at, ordered_at) <= now())
      `.execute(this.database);
      this.oldestOrderSeconds = Math.max(0, rows[0]?.seconds ?? 0);
    } catch (error) {
      this.logger.warn('oldest deletion not read', describeError(error));
    }
  }

  private async isReady(): Promise<boolean> {
    if (!this.readiness.isAccepting) return false;
    try {
      await sql`select 1`.execute(this.database);
      return await isMigrated(this.database, this.migrations);
    } catch (error) {
      this.logger.warn('database not ready', describeError(error));
      return false;
    }
  }
}
