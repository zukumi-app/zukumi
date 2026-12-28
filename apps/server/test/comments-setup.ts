import type { Id } from '@zukumi/model';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import type { Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

export let server: TestServer;
export let mira: Client;
export let jonas: Client;
export let aylin: Client;
export let lotte: Client;
export let emil: Client;
export let board: Id;

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeAll(async () => {
    server = await startServer();
    [mira, jonas, aylin, lotte, emil] = await Promise.all([
      server.signIn('mira'),
      server.signIn('jonas'),
      server.signIn('aylin'),
      server.signIn('lotte'),
      server.signIn('emil'),
    ]);
  });

  /** Aylin's board. Jonas may comment, Lotte is a guest who may comment, Emil may only look. */
  beforeEach(async () => {
    // Counts per minute, and every test starts with the same people.
    server.advanceTime(61_000);
    board = await aylin.createBoard('Planning');
    await aylin.share(board, accountOf('jonas'), 'comment');
    await aylin.share(board, accountOf('lotte'), 'comment');
    await aylin.share(board, accountOf('emil'), 'view');
  });

  afterAll(async () => {
    await server.close();
  });
}
