import { Logger } from '@nestjs/common';
import type { PostgresPool } from 'kysely';
import type { Pool, PoolClient } from 'pg';
import { describeError } from '../log.ts';

/**
 * Hands out no connection that is older than the last loss. A restart of the database ends all of
 * them, but each one only notices it a little later.
 */
export class RenewingPool implements PostgresPool {
  private losses = 0;
  /** How many losses there had been when the connection was made. */
  private readonly lossesBefore = new WeakMap<object, number>();
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
    // Without listeners, a lost connection would end the process, whether it is in use or not.
    pool.on('connect', (client) => {
      this.lossesBefore.set(client, this.losses);
      client.on('error', (error) => {
        this.noteLoss();
        new Logger('Database').warn('connection lost', describeError(error));
      });
    });
    pool.on('error', () => {
      // The connection itself has noted it already.
    });
  }

  get options(): object {
    return this.pool.options;
  }

  /** A query learns of the loss before its connection does. */
  noteLoss(): void {
    this.losses += 1;
  }

  /** Ends when no old connection is left, because the pool makes a new one then or fails. */
  async connect(): Promise<PoolClient> {
    for (;;) {
      const client = await this.pool.connect();
      if (this.lossesBefore.get(client) === this.losses) return client;
      client.release(true);
    }
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}
