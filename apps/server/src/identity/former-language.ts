import { Injectable } from '@nestjs/common';
import { languageSchema, type Language } from '@zukumi/model';
import { sql } from 'kysely';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Inject } from '../inject.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import type { Session } from './sessions.ts';

/**
 * The language a device remembers from before the update, `null` without one that is offered. What
 * somebody has chosen there since stands in another cookie, as it says nothing about anybody else.
 */
export function rememberedLanguage(cookies = ''): Language | null {
  const value = /(?:^|;\s*)zukumi-language=([^;]*)/.exec(cookies)?.[1];
  return languageSchema.safeParse(value).data ?? null;
}

/** Zukumi once took the language of the browser. Whoever got theirs that way keeps it as a choice. */
@Injectable()
export class FormerLanguage {
  private readonly database: Database;
  private readonly clock: Clock;

  constructor(@Inject(DATABASE) database: Database, @Inject(CLOCK) clock: Clock) {
    this.database = database;
    this.clock = clock;
  }

  /** Happens once for each account from before, on the first device that asks. */
  async keep({ person: { id } }: Pick<Session, 'person'>, cookies?: string): Promise<void> {
    const language = rememberedLanguage(cookies);
    await this.database.transaction().execute(async (transaction) => {
      const account = await transaction
        .updateTable('account')
        .from('organization')
        .set({ awaits_language: false })
        .whereRef('organization.id', '=', 'account.organization_id')
        .where('account.id', '=', id)
        .where('awaits_language', '=', true)
        .returning('default_language as byOrganization')
        .executeTakeFirst();
      if (account === undefined || language === null || language === account.byOrganization) return;
      await transaction
        .insertInto('preference')
        .values({
          account_id: id,
          data: JSON.stringify({ language }),
          updated_at: this.clock.now(),
        })
        .onConflict((conflict) =>
          conflict
            .column('account_id')
            .doUpdateSet({
              data: sql`preference.data || excluded.data`,
              updated_at: sql`excluded.updated_at`,
            })
            .where(sql`preference.data ->> 'language'`, 'is', null),
        )
        .execute();
    });
  }
}
