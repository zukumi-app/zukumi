import {
  type DynamicModule,
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Clock } from './clock.ts';
import { createPool, connect, type Database } from './database/database.ts';
import type { Migrations } from './database/migrations.ts';
import { Readiness } from './health/readiness.ts';
import { RequestLimits } from './http/request-limits.ts';
import { Metrics } from './metrics/metrics.ts';
import { StopPoints } from './stop-points.ts';
import {
  BUS_URL,
  CLOCK,
  DATABASE,
  MIGRATIONS,
  PUBLIC_ORIGIN,
  REQUESTS_PER_MINUTE,
} from './tokens.ts';

export interface CoreOptions {
  readonly databaseUrl: string;
  readonly busUrl: string;
  readonly publicOrigin: URL;
  /** Most requests of one person to one instance. */
  readonly requestsPerMinute: number;
  readonly clock: Clock;
  readonly migrations: Migrations;
  /** Place at which a test ends the process. */
  readonly stopAt?: string | null;
}

/** What every module needs. Closes the database when all others are done. */
@Global()
@Module({})
export class CoreModule implements OnApplicationShutdown {
  static with(options: CoreOptions): DynamicModule {
    const metrics = new Metrics();
    const pool = createPool(options.databaseUrl);
    metrics.addGauge(
      'zukumi_database_connections_used',
      'Database connections in use.',
      () => pool.totalCount - pool.idleCount,
    );
    metrics.addGauge(
      'zukumi_database_connections_awaited',
      'Queries that wait for a database connection.',
      () => pool.waitingCount,
    );
    const providers = [
      { provide: DATABASE, useValue: connect(options.databaseUrl, pool) },
      { provide: MIGRATIONS, useValue: options.migrations },
      { provide: CLOCK, useValue: options.clock },
      { provide: BUS_URL, useValue: options.busUrl },
      { provide: PUBLIC_ORIGIN, useValue: options.publicOrigin },
      { provide: REQUESTS_PER_MINUTE, useValue: options.requestsPerMinute },
      { provide: Metrics, useValue: metrics },
      { provide: StopPoints, useValue: new StopPoints(options.stopAt ?? null) },
      Readiness,
      RequestLimits,
    ];
    return { module: CoreModule, providers, exports: providers };
  }

  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async onApplicationShutdown(): Promise<void> {
    await this.database.destroy();
  }
}
