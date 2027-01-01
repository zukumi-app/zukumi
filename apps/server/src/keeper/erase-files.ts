import type { Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import type { BoardFiles } from './board-files.ts';

/** Tables whose rows have pictures of their own. A test finds those that are missing. */
export const ownersOfFiles = ['board', 'template', 'team_logo', 'account_picture'] as const;

/**
 * Deletes the pictures of something that no longer exists or was never finished. If it exists, they
 * stay and there is nothing to do. Tells whether they are gone.
 */
export async function eraseFiles(
  database: Database,
  files: BoardFiles,
  target: Id,
): Promise<boolean> {
  for (const table of ownersOfFiles) {
    const owner = await database
      .selectFrom(table)
      .select('id')
      .where('id', '=', target)
      .executeTakeFirst();
    if (owner !== undefined) return false;
  }
  await files.erase(target);
  return true;
}
