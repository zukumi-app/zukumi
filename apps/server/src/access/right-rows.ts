import type { Id, PersonRole } from '@zukumi/model';
import type { LinkRight } from '@zukumi/model/service';
import { sql, type QueryCreator, type RawBuilder, type SqlBool } from 'kysely';
import type { Tables } from '../database/database.ts';
import { isAdmitting } from './admitting-links.ts';
import type { Candidate } from './candidates.ts';
import type { RightRow } from './current-right.ts';
import { linkRank, linkRight, nextLinkChange } from './link-right.ts';

/** In the trash, a board gives nobody any right but that to bring it back or to delete it. */
export type Shelf = 'in_use' | 'in_trash';

export interface WantedRights {
  readonly boards: readonly Id[];
  readonly persons: readonly Id[];
  readonly shelf: Shelf;
  /** Leaves out all other pairs, as people of one board often have nothing to do with the next. */
  readonly only?: readonly Candidate[];
}

/** What decides about the rights of all these people on all these boards. */
export async function rightRows(
  database: QueryCreator<Tables>,
  { boards, persons, shelf, only }: WantedRights,
  now: Date,
): Promise<RightRow[]> {
  if (boards.length === 0 || persons.length === 0) return [];
  return peopleOnBoards(database, persons, now)
    .select([
      'board.id as board',
      'person.id',
      'person.role',
      'board.owner_id as owner',
      'board.member_default as memberDefault',
      'member.role as teamRole',
      'entry.access_right as entry',
      'project_entry.access_right as projectEntry',
      'reason.until as reasonEndsAt',
      'link.id as linkId',
      'link.right as linkRight',
      'link.next_right as nextLinkRight',
      'link.changes_at as linkChangesAt',
      'workshop.open_until as openUntil',
    ])
    .where('board.id', 'in', boards)
    .where('board.trashed_at', shelf === 'in_use' ? 'is' : 'is not', null)
    .$if(only !== undefined, (query) =>
      query.where(
        sql<SqlBool>`(board.id, person.id) in (
          select * from unnest(
            ${only?.map(({ board }) => board)}::uuid[],
            ${only?.map(({ person }) => person)}::uuid[]
          )
        )`,
      ),
    )
    .execute();
}

function peopleOnBoards(database: QueryCreator<Tables>, persons: readonly Id[], now: Date) {
  return database
    .with('person', (query) => peopleAmong(query, persons))
    .selectFrom('board')
    .innerJoin('organization', 'organization.id', 'board.organization_id')
    .innerJoin('person', (join) => join.onTrue())
    .leftJoin('board_access as entry', (join) =>
      join.onRef('entry.board_id', '=', 'board.id').onRef('entry.account_id', '=', 'person.id'),
    )
    .leftJoin('project_access as project_entry', (join) =>
      join
        .onRef('project_entry.project_id', '=', 'board.project_id')
        .onRef('project_entry.account_id', '=', 'person.id'),
    )
    .leftJoin('team_member as member', (join) =>
      join
        .onRef('member.team_id', '=', 'board.team_id')
        .onRef('member.account_id', '=', 'person.id'),
    )
    .leftJoin('admin_visit as reason', (join) =>
      join
        .onRef('reason.board_id', '=', 'board.id')
        .onRef('reason.account_id', '=', 'person.id')
        .on('reason.until', '>', now),
    )
    .leftJoinLateral(
      (query) =>
        query
          .selectFrom('share_link')
          .select([
            'share_link.id',
            linkRight('share_link', 'organization.highest_link_right', now).as('right'),
            nextLinkChange('share_link', now).as('changes_at'),
            secondLinkRight(now).as('next_right'),
          ])
          .whereRef('share_link.board_id', '=', 'board.id')
          .where((builder) => isAdmitting(builder, builder.ref('person.id'), now))
          .orderBy(linkRank('share_link', 'organization.highest_link_right', now))
          .orderBy('share_link.expires_at', 'desc')
          .orderBy('share_link.id')
          .limit(1)
          .as('link'),
      (join) => join.onTrue(),
    )
    .leftJoin('workshop', (join) =>
      join.onRef('workshop.board_id', '=', 'board.id').on('workshop.open_until', '>', now),
    );
}

/** What the link after the strongest gives. Goes by the same order, or it could skip one of two. */
function secondLinkRight(now: Date): RawBuilder<LinkRight | null> {
  const limit = 'organization.highest_link_right';
  return sql`lead(${linkRight('share_link', limit, now)}) over (
    order by ${linkRank('share_link', limit, now)}, share_link.expires_at desc, share_link.id
  )`;
}

/** Accounts that are not blocked, and guests. As one value, because there is a limit to their number. */
function peopleAmong(query: QueryCreator<Tables>, persons: readonly Id[]) {
  const anyone = sql<Id>`any(${persons}::uuid[])`;
  return query
    .selectFrom('account')
    .select(['id', sql<PersonRole>`role`.as('role')])
    .where('id', '=', anyone)
    .where('blocked_at', 'is', null)
    .unionAll(
      query
        .selectFrom('guest')
        .select(['id', sql<PersonRole>`'link_guest'`.as('role')])
        .where('id', '=', anyone),
    );
}
