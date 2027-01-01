import { type DynamicModule, Global, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { Clock } from './clock.ts';
import type { MailConfiguration } from './config.ts';
import { createPool, connect, type Database } from './database/database.ts';
import type { Migrations } from './database/migrations.ts';
import { Readiness } from './health/readiness.ts';
import { RequestLimits } from './http/request-limits.ts';
import type { OidcSettings } from './identity/oidc-client.ts';
import { Metrics } from './metrics/metrics.ts';
import { StopPoints } from './stop-points.ts';
import {
  BUS_URL,
  CLOCK,
  DATABASE,
  MAIL,
  MIGRATIONS,
  OIDC,
  PUBLIC_ORIGIN,
  REQUESTS_PER_MINUTE,
  SETTINGS_KEY,
  valueFor,
} from './tokens.ts';
import { Inject } from './inject.ts';

export interface CoreOptions {
  readonly databaseUrl: string;
  readonly busUrl: string;
  readonly publicOrigin: URL;
  /** Most requests of one person to one instance. */
  readonly requestsPerMinute: number;
  /** 32 bytes that encrypt what may hint at somebody's health. */
  readonly settingsKey: Buffer;
  readonly clock: Clock;
  readonly migrations: Migrations;
  /** Place at which a test ends the process. */
  readonly stopAt?: string | null;
  /** The provider everybody signs in with. Without one, people pick a demo person. */
  readonly oidc?: OidcSettings | null;
  /** The server that takes mail. Without one, nothing is sent. */
  readonly mail?: MailConfiguration | null;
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
      valueFor(DATABASE, connect(options.databaseUrl, pool)),
      valueFor(MIGRATIONS, options.migrations),
      valueFor(CLOCK, options.clock),
      valueFor(BUS_URL, options.busUrl),
      valueFor(PUBLIC_ORIGIN, options.publicOrigin),
      valueFor(OIDC, options.oidc ?? null),
      valueFor(MAIL, options.mail ?? null),
      valueFor(REQUESTS_PER_MINUTE, options.requestsPerMinute),
      valueFor(SETTINGS_KEY, options.settingsKey),
      { provide: Metrics, useValue: metrics },
      { provide: StopPoints, useValue: new StopPoints(options.stopAt ?? null) },
      Readiness,
      RequestLimits,
    ];
    return { module: CoreModule, providers, exports: providers };
  }

  private readonly database: Database;

  constructor(@Inject(DATABASE) database: Database) {
    this.database = database;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.database.destroy();
  }
}
