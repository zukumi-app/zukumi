import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import { portionsOf } from '../database/portions.ts';
import { withoutHiddenFrames } from './votes.ts';

/**
 * Takes over the votes that are closed, with the sums only. Nobody can vote in a copy, and nobody
 * learns from it what a hidden frame is about.
 */
export async function copyVoteResults(
  transaction: Database,
  from: Id,
  to: Id,
  objects: ReadonlyMap<Id, Id>,
): Promise<void> {
  const votes = await transaction
    .selectFrom('vote')
    .selectAll()
    .where('board_id', '=', from)
    .where('closed_at', 'is not', null)
    .execute();
  const shown = await withoutHiddenFrames(transaction, from, votes);
  const copies = shown.flatMap(({ result, frame_id: frame, ...vote }) => {
    if (result === null) return [];
    const ranking = result.ranking.flatMap(({ object, votes: count }) => {
      const copy = objects.get(object);
      return copy === undefined ? [] : [{ object: copy, votes: count }];
    });
    return [
      {
        ...vote,
        id: randomUUID(),
        board_id: to,
        frame_id: objects.get(frame ?? '') ?? null,
        result: JSON.stringify({ ...result, ranking }),
      },
    ];
  });
  for (const some of portionsOf(copies)) {
    await transaction.insertInto('vote').values(some).execute();
  }
}
