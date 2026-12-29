import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Id } from '@zukumi/model';
import { inject } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createClock } from '../../src/clock.ts';
import { requestsPerMinute } from '../../src/config.ts';
import { connect, type Database } from '../../src/database/database.ts';
import { migrations } from '../../src/database/migrations.ts';
import { migrate } from '../../src/database/migrator.ts';
import { createDemoContent } from '../../src/demo/demo-content.ts';
import { demoId } from '../../src/identity/demo-persons.ts';
import type { OidcSettings } from '../../src/identity/oidc-client.ts';
import { asApplication, createDatabase } from '../database.ts';
import { Client } from './client.ts';
import { freePort } from './free-port.ts';

/** The same for all servers of a test, which may share a database. */
export const settingsKey = Buffer.alloc(32, 7);

export type Person = 'mira' | 'jonas' | 'aylin' | 'lotte' | 'emil';

export interface TestServer {
  readonly url: string;
  readonly databaseUrl: string;
  /** Access of the owner, for preparing and looking behind the scenes. */
  readonly database: Database;
  readonly app: NestFastifyApplication;
  readonly mediaDirectory: string;
  /** What its clock says. */
  now: () => number;
  /** Moves the clock of the server forward. */
  advanceTime: (milliseconds: number) => void;
  /** From now on only the test moves the clock, so that nothing ends while it is still looking. */
  stopTime: (at: number) => void;
  signIn: (person: Person) => Promise<Client>;
  close: () => Promise<void>;
}

export function accountOf(person: Person): Id {
  return demoId(`account/${person}`);
}

/** Creates a database with the demo content. */
export async function createDemoDatabase(): Promise<string> {
  const databaseUrl = await createDatabase();
  const database = connect(databaseUrl);
  try {
    await migrate(database, migrations);
    await createDemoContent(database, createClock());
  } finally {
    await database.destroy();
  }
  return databaseUrl;
}

/** Starts the server inside the test process on a free port. */
export async function startServer(
  given: { readonly databaseUrl?: string; readonly oidc?: OidcSettings } = {},
): Promise<TestServer> {
  const { databaseUrl = await createDemoDatabase(), oidc = null } = given;
  const directory = await mkdtemp(join(tmpdir(), 'zukumi-web-'));
  await writeFile(join(directory, '200.html'), '<html></html>');
  let offset = 0;
  let stoppedAt: number | null = null;
  const now = (): number => (stoppedAt ?? Date.now()) + offset;
  const port = await freePort();
  const app = await createApp({
    databaseUrl: asApplication(databaseUrl),
    busUrl: inject('busUrl'),
    publicOrigin: new URL(`http://127.0.0.1:${String(port)}`),
    requestsPerMinute: requestsPerMinute.production,
    settingsKey,
    mediaDirectory: directory,
    clock: { now: () => new Date(now()) },
    webRoot: pathToFileURL(`${directory}/`),
    oidc,
  });
  app.useLogger(false);
  await app.listen(port, '127.0.0.1');
  const url = await app.getUrl();
  const database = connect(databaseUrl);
  return {
    url,
    databaseUrl,
    database,
    app,
    mediaDirectory: directory,
    now,
    advanceTime: (milliseconds) => {
      offset += milliseconds;
    },
    stopTime: (at) => {
      stoppedAt = at;
    },
    signIn: async (person) => signIn(url, person),
    close: async () => {
      await app.close();
      await database.destroy();
      await rm(directory, { recursive: true });
    },
  };
}

export async function signIn(url: string, person: Person): Promise<Client> {
  const client = new Client(url);
  const { status } = await client.request('POST', '/auth/demo', { body: { person } });
  if (status !== 200) throw new Error(`Signing in failed with ${String(status)}`);
  return client;
}
