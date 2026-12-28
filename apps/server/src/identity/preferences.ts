import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  completePreferences,
  type Preferences,
  type PreferencesPatch,
  type StoredPreferences,
} from '@zukumi/model/service';
import type { Clock } from '../clock.ts';
import type { SelectQueryBuilder } from 'kysely';
import type { Database, Tables } from '../database/database.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import type { Session } from './sessions.ts';
import { SettingsSeal } from './settings-seal.ts';
import { Inject } from '../inject.ts';

type Owner = Pick<Session, 'person' | 'role'>;
type RowIn<Table extends keyof Tables> = SelectQueryBuilder<
  Tables,
  Table,
  { data: StoredPreferences; sealed: Buffer | null }
>;

/** Guests keep their preferences in their own row, so that both disappear together. */
@Injectable()
export class PreferencesStore {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly seal: SettingsSeal;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(SettingsSeal) seal: SettingsSeal,
  ) {
    this.database = database;
    this.clock = clock;
    this.seal = seal;
  }

  async of({ person: { id }, role }: Owner): Promise<Preferences> {
    const row =
      role === 'link_guest'
        ? await guestRow(this.database, id).executeTakeFirstOrThrow()
        : await accountRow(this.database, id).executeTakeFirst();
    return completePreferences(row === undefined ? {} : this.seal.join(id, row));
  }

  /** Changes only what the patch names, also when several tabs save at the same time. */
  change({ person: { id }, role }: Owner, patch: PreferencesPatch): Promise<Preferences> {
    return this.database.transaction().execute(async (transaction) => {
      if (role === 'link_guest') {
        const row = await guestRow(transaction, id).forUpdate().executeTakeFirstOrThrow();
        const { data, sealed, preferences } = this.seal.change(id, row, patch);
        await transaction
          .updateTable('guest')
          .set({ preferences: data, sealed })
          .where('id', '=', id)
          .execute();
        return completePreferences(preferences);
      }
      const now = this.clock.now();
      // The first change of a person needs a row that a second one can wait for.
      await transaction
        .insertInto('preference')
        .values({ account_id: id, data: '{}', updated_at: now })
        .onConflict((conflict) => conflict.column('account_id').doNothing())
        .execute();
      const row = await accountRow(transaction, id).forUpdate().executeTakeFirstOrThrow();
      const { data, sealed, preferences } = this.seal.change(id, row, patch);
      await transaction
        .updateTable('preference')
        .set({ data, sealed, updated_at: now })
        .where('account_id', '=', id)
        .execute();
      return completePreferences(preferences);
    });
  }
}

function accountRow(database: Database, id: Id): RowIn<'preference'> {
  return database.selectFrom('preference').select(['data', 'sealed']).where('account_id', '=', id);
}

function guestRow(database: Database, id: Id): RowIn<'guest'> {
  return database
    .selectFrom('guest')
    .select(['preferences as data', 'sealed'])
    .where('id', '=', id);
}
