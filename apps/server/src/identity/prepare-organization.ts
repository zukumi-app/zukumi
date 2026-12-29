import { randomUUID } from 'node:crypto';
import type { Database } from '../database/database.ts';

/**
 * Gives a new installation its organization and names who becomes the first owner by signing in. Changes
 * nothing about an organization that has an owner, so it can run with every start. Tells whether it has
 * one.
 */
export async function prepareOrganization(
  database: Database,
  firstOwnerEmail: string | null,
): Promise<boolean> {
  return database.transaction().execute(async (transaction) => {
    const known = await transaction
      .selectFrom('organization')
      .select('id')
      .orderBy('id')
      .limit(1)
      .executeTakeFirst();
    const id = known?.id ?? randomUUID();
    if (known === undefined) {
      await transaction
        .insertInto('organization')
        .values({ id, name: 'Zukumi', default_language: 'en' })
        .execute();
    }
    const owner = await transaction
      .selectFrom('account')
      .select('id')
      .where('organization_id', '=', id)
      .where('role', '=', 'owner')
      .limit(1)
      .executeTakeFirst();
    await transaction
      .updateTable('organization')
      .set({ first_owner_email: owner === undefined ? firstOwnerEmail : null })
      .where('id', '=', id)
      .execute();
    return owner !== undefined;
  });
}
