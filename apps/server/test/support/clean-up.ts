import { expect } from 'vitest';
import { connect } from '../../src/database/database.ts';
import { BoardFiles } from '../../src/keeper/board-files.ts';
import { executeNextOrder } from '../../src/keeper/execute-orders.ts';
import { eraseLeftFiles } from '../../src/keeper/unused-pictures.ts';
import { asKeeper } from './keeper.ts';
import type { TestServer } from './server.ts';

/** Lets the keeper carry out every order that is due by then. */
export async function executeOrders(
  { databaseUrl, mediaDirectory }: TestServer,
  then: Date,
): Promise<void> {
  const files = new BoardFiles(mediaDirectory);
  const keeper = connect(asKeeper(databaseUrl));
  const failures: unknown[] = [];
  for (;;) {
    const executed = await executeNextOrder(keeper, files, then);
    if (executed === null) break;
    failures.push(executed.failure);
  }
  await keeper.destroy();
  expect(failures.filter((failure) => failure !== null)).toEqual([]);
}

/** Lets the keeper delete files without a picture, as in its daily run on the next day. */
export async function deleteLeftFiles({ databaseUrl, mediaDirectory }: TestServer): Promise<void> {
  const keeper = connect(asKeeper(databaseUrl));
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000);
  const { failures } = await eraseLeftFiles(keeper, new BoardFiles(mediaDirectory), tomorrow);
  await keeper.destroy();
  expect(failures).toEqual([]);
}
