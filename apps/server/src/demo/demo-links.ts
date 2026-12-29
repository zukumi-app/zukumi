import type { Language } from '@zukumi/model';
import { usualLinkDays } from '@zukumi/model/service';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { demoId } from '../identity/demo-persons.ts';
import { hashOf } from '../identity/token.ts';
import { demoLanguages } from './demo-board.ts';

const dayMs = 24 * 60 * 60 * 1000;

/**
 * Not a secret: everybody can read it here. It opens an invented board on the own machine, where people
 * sign in without a password anyway. It must never exist in any other environment.
 */
export function demoLinkToken(language: Language): string {
  return `demo-${language}`;
}

/**
 * Adds a link for guests to each demo board and never changes one that is there. It ends a fixed time
 * after the board was created, so a link that was revoked and forgotten since does not come back.
 */
export async function createDemoLinks(database: Database, clock: Clock): Promise<void> {
  const now = clock.now();
  for (const language of demoLanguages) {
    const board = await database
      .selectFrom('board')
      .select(['id', 'created_on'])
      .where('id', '=', demoId(`board/${language}`))
      .executeTakeFirst();
    if (board === undefined || board.created_on === null) continue;
    const end = new Date(Date.parse(board.created_on) + usualLinkDays * dayMs);
    if (end <= now) continue;
    await database
      .insertInto('share_link')
      .values({
        id: demoId(`link/${language}`),
        board_id: board.id,
        token_hash: hashOf(demoLinkToken(language)),
        access_right: 'edit',
        created_by: demoId('account/mira'),
        created_at: now,
        expires_at: end,
      })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}
