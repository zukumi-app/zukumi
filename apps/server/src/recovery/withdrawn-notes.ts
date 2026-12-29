import { idSchema } from '@zukumi/model';
import { z } from 'zod';
import type { Database } from '../database/database.ts';
import type { RecoveryRecord } from './recovery-list.ts';

export const hiddenNotes = 'hidden_note';

const recordSchema = z.object({
  round_id: idSchema,
  id: idSchema,
  version: z.number().int(),
  /** Otherwise its author has brought it back. */
  withdrawn: z.boolean(),
});

const readRecord = ({ key, change }: RecoveryRecord) =>
  recordSchema.safeParse({ ...key, ...change });

/** Leaves out what somebody has done with a hidden note before they changed their mind. */
export function withoutOutdated(records: readonly RecoveryRecord[]): RecoveryRecord[] {
  const newest = new Map<string, number>();
  const placeOf = (record: RecoveryRecord) => {
    const { success, data } = readRecord(record);
    return record.source === hiddenNotes && success
      ? { note: `${data.round_id} ${data.id}`, version: data.version }
      : null;
  };
  for (const record of records) {
    const place = placeOf(record);
    if (place === null) continue;
    newest.set(place.note, Math.max(place.version, newest.get(place.note) ?? 0));
  }
  return records.filter((record) => {
    const place = placeOf(record);
    return place === null || place.version === newest.get(place.note);
  });
}

/** Leaves a newer version alone, because the backup has it already. */
export async function repeatWithdrawal(database: Database, record: RecoveryRecord): Promise<void> {
  const {
    round_id: round,
    id,
    version,
    withdrawn,
  } = recordSchema.parse({
    ...record.key,
    ...record.change,
  });
  if (!withdrawn) return;
  await database
    .updateTable('hidden_note')
    .set({ version, content: null })
    .where('round_id', '=', round)
    .where('id', '=', id)
    .where('version', '<', version)
    .execute();
}
