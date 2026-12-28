import { Injectable } from '@nestjs/common';
import type { Role } from '@zukumi/model';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { DATABASE } from '../tokens.ts';
import { isAdministrator } from '../identity/roles.ts';
import { Inject } from '../inject.ts';

/**
 * The way for every change by the administration: lock the organization, check the role, write. One
 * after the other, two owners cannot take the role from each other at the same time.
 */
@Injectable()
export class AdministrativeChange {
  private readonly database: Database;

  constructor(@Inject(DATABASE) database: Database) {
    this.database = database;
  }

  async run<T>(
    { person, organization }: Session,
    write: (transaction: DatabaseTransaction, role: Role) => Promise<T>,
  ): Promise<T> {
    return this.database.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('organization')
        .select('id')
        .where('id', '=', organization)
        .forNoKeyUpdate()
        .execute();
      const actor = await transaction
        .selectFrom('account')
        .select('role')
        .where('id', '=', person.id)
        .where('blocked_at', 'is', null)
        .executeTakeFirst();
      if (actor === undefined || !isAdministrator(actor.role)) {
        throw new ProblemException('forbidden');
      }
      return write(transaction, actor.role);
    });
  }
}
