import type { Id } from '@zukumi/model';
import type { Clock } from '../../src/clock.ts';
import { insertRound } from '../../src/rounds/round-store.ts';
import { CLOCK } from '../../src/tokens.ts';
import type { TestServer } from './server.ts';

const rect = { x: 0, y: 0, width: 800, height: 600 };

/** Begins a round without its routes, for tests of what has to wait meanwhile. */
export function beginRound(
  { app, database }: TestServer,
  board: Id,
  durationMs: number | null = null,
): Promise<void> {
  const settings = {
    center: { x: 400, y: 300 },
    area: { type: 'view', rect },
    durationMs,
    names: 'shown',
    others: 'sheets',
    look: null,
  } as const;
  const now = app.get<Clock>(CLOCK).now();
  return database
    .transaction()
    .execute((transaction) =>
      insertRound(transaction, board, { settings, place: { rect, from: null }, now }),
    );
}
