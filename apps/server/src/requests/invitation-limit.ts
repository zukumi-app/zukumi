import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Inject } from '../inject.ts';

const invitationsPerHour = 100;
const notFoundPerHour = 20;

/**
 * Keeps people from trying out addresses and from flooding others with notifications. All instances
 * share the count, so it is in the database.
 */
@Injectable()
export class InvitationLimit {
  private readonly database: Database;
  private readonly clock: Clock;

  constructor(@Inject(DATABASE) database: Database, @Inject(CLOCK) clock: Clock) {
    this.database = database;
    this.clock = clock;
  }

  /**
   * Every invitation counts as one that finds nobody until the opposite is certain. So many at the same
   * moment cannot find out more than one after the other. Not to be called in a transaction.
   */
  async count<Result>(person: Id, invite: () => Promise<Result>): Promise<Result> {
    const countedFrom = await this.begin(person);
    try {
      const result = await invite();
      await this.takeBack(person, countedFrom);
      return result;
    } catch (error) {
      const hasFoundNobody = error instanceof ProblemException && error.code === 'unknown_person';
      if (!hasFoundNobody) await this.takeBack(person, countedFrom);
      throw error;
    }
  }

  /** The beginning of the hour that counts. Fails if one of the limits is used up, whoever is invited. */
  private async begin(person: Id): Promise<Date> {
    const now = sql`${this.clock.now()}::timestamptz`;
    const isOver = sql`known.counted_from <= ${now} - interval '1 hour'`;
    const { rows } = await sql<{ countedFrom: Date }>`
      insert into invitation_count as known (account_id, counted_from, invitations, not_found)
      values (${person}, ${now}, 1, 1)
      on conflict (account_id) do update set
        counted_from = case when ${isOver} then ${now} else known.counted_from end,
        invitations = case when ${isOver} then 1 else known.invitations + 1 end,
        not_found = case when ${isOver} then 1 else known.not_found + 1 end
      where ${isOver} or (
        known.invitations < ${invitationsPerHour} and known.not_found < ${notFoundPerHour}
      )
      returning counted_from as "countedFrom"
    `.execute(this.database);
    const [hour] = rows;
    if (hour === undefined) throw new ProblemException('rate_limited');
    return hour.countedFrom;
  }

  /** Only within the same hour. What belongs to the next one has to stay as it is. */
  private async takeBack(person: Id, countedFrom: Date): Promise<void> {
    await sql`
      update invitation_count set not_found = greatest(not_found - 1, 0)
      where account_id = ${person} and counted_from = ${countedFrom}::timestamptz
    `.execute(this.database);
  }
}
