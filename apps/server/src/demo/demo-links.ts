import { languages, longestShareLinkMs, type Language } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { demoId } from '../identity/demo-persons.ts';
import { hashOf } from '../identity/token.ts';

/**
 * Not a secret: everybody can read it here. It opens an invented board on the own machine, where people
 * sign in without a password anyway. It must never exist in any other environment.
 */
export function demoLinkToken(language: Language): string {
  return `demo-${language}`;
}

/** Adds a link for guests to each demo board and never changes one that is there. */
export async function createDemoLinks(database: Database, clock: Clock): Promise<void> {
  const now = clock.now();
  await database
    .insertInto('share_link')
    .values(
      languages.map((language) => ({
        id: demoId(`link/${language}`),
        board_id: demoId(`board/${language}`),
        token_hash: hashOf(demoLinkToken(language)),
        access_right: 'edit' as const,
        created_by: demoId('account/mira'),
        created_at: now,
        expires_at: new Date(now.getTime() + longestShareLinkMs),
      })),
    )
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
