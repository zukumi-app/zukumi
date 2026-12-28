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
  metrics(): string {
    return this.metricsOfInstance.render();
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
