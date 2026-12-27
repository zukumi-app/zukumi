import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import type { StoredHappening } from './tables.ts';

interface NewEvent {
  readonly by: Id;
  readonly at: Date;
  /** Whom it is about, if that is somebody else. */
  readonly subject?: Id;
}

/** Belongs into the transaction of the change. Then neither exists without the other. */
export async function recordEvent(
  transaction: Database,
  board: Id,
  happening: StoredHappening,
  { by, at, subject }: NewEvent,
): Promise<void> {
  await transaction
    .insertInto('board_event')
    .values({
      id: randomUUID(),
      board_id: board,
      happened_at: at,
      person_id: by,
      subject_id: subject ?? null,
      happening: JSON.stringify(happening),
    })
    .execute();
}
