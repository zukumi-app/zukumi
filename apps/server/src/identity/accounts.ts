import { Injectable } from '@nestjs/common';
import { idSchema, limits, type Id } from '@zukumi/model';
import { knownPlugins, type Me, type Page, type PersonRef } from '@zukumi/model/service';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Database } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { DATABASE } from '../tokens.ts';
import { accountRef, shownPicture } from './people.ts';
import { Inject } from '../inject.ts';

/** The database takes no control characters, and no name contains one. */
const positionSchema = z.object({ name: z.string().regex(/^\P{Cc}*$/u), id: idSchema });

/** Same order for every language, so that the pages of a list fit together. */
const byName = inNameOrder('account.display_name');

@Injectable()
export class Accounts {
  private readonly database: Database;

  constructor(@Inject(DATABASE) database: Database) {
    this.database = database;
  }

  /** What everybody with an account may know about their organization. */
  organization(id: Id): Promise<NonNullable<Me['organization']>> {
    return this.database
      .selectFrom('organization')
      .select(['name', 'default_language as defaultLanguage'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
  }

  /** Also for guests, who learn nothing else about the organization. */
  async rulesOf(organization: Id): Promise<Pick<Me, 'mayHidePointer' | 'plugins'>> {
    const { mayHidePointer, plugins } = await this.database
      .selectFrom('organization')
      .select(['allows_hiding_pointer as mayHidePointer', 'plugins'])
      .where('id', '=', organization)
      .executeTakeFirstOrThrow();
    return { mayHidePointer, plugins: knownPlugins(plugins) };
  }

  /** Also while the person prefers the figure. */
  async pictureOf(account: Id): Promise<Id | null> {
    const row = await this.database
      .selectFrom('account_picture')
      .select('id')
      .where('account_id', '=', account)
      .executeTakeFirst();
    return row?.id ?? null;
  }

  /** People to invite. Whoever is blocked or about to be deleted could not come. */
  async list(organization: Id, cursor: string | undefined): Promise<Page<PersonRef>> {
    const after = decodeCursor(positionSchema, cursor);
    const rows = await this.database
      .selectFrom('account')
      .select(['id', 'display_name as name', 'color', shownPicture('account.id').as('picture')])
      .where('organization_id', '=', organization)
      .where('blocked_at', 'is', null)
      .$if(after !== null, (query) =>
        query.where(sql<boolean>`(${byName}, account.id) > (${after?.name}, ${after?.id}::uuid)`),
      )
      .orderBy(byName)
      .orderBy('id')
      .limit(limits.itemsPerPage + 1)
      .execute();
    return toPage(rows, limits.itemsPerPage, accountRef, ({ name, id }) => ({ name, id }));
  }
}
