import { randomBytes, randomUUID } from 'node:crypto';
import type { Database } from '../../src/database/database.ts';

/** For everybody, as if the provider had given them once. There are no files. */
export async function givePictures(database: Database): Promise<void> {
  await database
    .insertInto('account_picture')
    .columns(['id', 'account_id', 'type', 'bytes', 'sha256'])
    .expression((builder) =>
      builder
        .selectFrom('account')
        .select((select) => [
          select.val(randomUUID()).$castTo<string>().as('id'),
          'account.id as account_id',
          select.val('image/webp').$castTo<'image/webp'>().as('type'),
          select.val(1).$castTo<number>().as('bytes'),
          select.val(randomBytes(32)).$castTo<Buffer>().as('sha256'),
        ]),
    )
    .execute();
}
