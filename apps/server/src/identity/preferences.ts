import { Inject, Injectable } from '@nestjs/common';
import { completePreferences, type Preferences, type PreferencesPatch } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import type { Session } from './sessions.ts';

type Owner = Pick<Session, 'person' | 'role'>;

/** Guests keep their preferences in their own row, so that both disappear together. */
@Injectable()
export class PreferencesStore {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async of({ person, role }: Owner): Promise<Preferences> {
    if (role === 'link_guest') {
      const { preferences } = await this.database
        .selectFrom('guest')
        .select('preferences')
        .where('id', '=', person.id)
        .executeTakeFirstOrThrow();
      return completePreferences(preferences);
    }
    const row = await this.database
      .selectFrom('preference')
      .select('data')
      .where('account_id', '=', person.id)
      .executeTakeFirst();
    return completePreferences(row?.data);
  }

  /** Changes only what the patch names, also when several tabs save at the same time. */
  async change({ person, role }: Owner, patch: PreferencesPatch): Promise<Preferences> {
    const changed = JSON.stringify(patch);
    if (role === 'link_guest') {
      const { preferences } = await this.database
        .updateTable('guest')
        .set({ preferences: merged('preferences', changed) })
        .where('id', '=', person.id)
        .returning('preferences')
        .executeTakeFirstOrThrow();
      return completePreferences(preferences);
    }
    const values = { data: changed, updated_at: this.clock.now() };
    const { data } = await this.database
      .insertInto('preference')
      .values({ account_id: person.id, ...values })
      .onConflict((conflict) =>
        conflict.column('account_id').doUpdateSet({
          data: merged('preference.data', changed),
          updated_at: values.updated_at,
        }),
      )
      .returning('data')
      .executeTakeFirstOrThrow();
    return completePreferences(data);
  }
}

/** The kinds of notifications are merged one by one, everything else is replaced as a whole. */
function merged(column: string, patch: string): RawBuilder<never> {
  const saved = sql.ref(column);
  return sql`${saved} || ${patch}::jsonb || case
    when ${patch}::jsonb -> 'notifications' is null then '{}'::jsonb
    else jsonb_build_object(
      'notifications',
      coalesce(${saved} -> 'notifications', '{}'::jsonb) || (${patch}::jsonb -> 'notifications')
    )
  end`;
}
