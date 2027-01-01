import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import type { SettingsSeal } from '../identity/settings-seal.ts';
import {
  type VisibleBoards,
  projectsOf,
  eventsOf,
  type PersonalDataSection,
} from './personal-data-rows.ts';
import { personalWork } from './personal-work.ts';

/** Everything that is stored about a person, one section for each kind of data. */
export const personalDataSections: readonly PersonalDataSection[] = [
  {
    name: 'account',
    columns: ['account.id'],
    isPrivate: false,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('account')
        .select([
          'id',
          'display_name as name',
          'email',
          'email_confirmed_at as emailConfirmedAt',
          'issuer',
          'subject',
          'color',
          'role',
          'created_at as createdAt',
          'blocked_at as blockedAt',
          'deletion_at as deletionAt',
        ])
        .where('id', '=', person)
        .executeTakeFirstOrThrow(),
  },
  {
    name: 'picture',
    columns: ['account_picture.account_id', 'account_picture.id', 'account_picture.sha256'],
    isPrivate: false,
    read: async (database: Database, person: Id): Promise<unknown> => {
      const row = await database
        .selectFrom('account_picture')
        .select(['id', 'type', 'bytes'])
        .where('account_id', '=', person)
        .executeTakeFirst();
      if (row === undefined) return null;
      const { id, ...picture } = row;
      return { ...picture, address: `/api/accounts/${person}/picture/${id}` };
    },
  },
  {
    // Some of them hint at the person's health.
    name: 'preferences',
    columns: ['preference.account_id', 'preference.sealed'],
    isPrivate: true,
    read: async (
      database: Database,
      person: Id,
      _isVisible: VisibleBoards,
      seal: SettingsSeal,
    ): Promise<unknown> => {
      const row = await database
        .selectFrom('preference')
        .select(['data', 'sealed'])
        .where('account_id', '=', person)
        .executeTakeFirst();
      return row === undefined ? {} : seal.join(person, row);
    },
  },
  {
    name: 'sessions',
    columns: ['session.account_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('session')
        .select(['created_at as createdAt', 'expires_at as expiresAt'])
        .where('account_id', '=', person)
        .orderBy('created_at')
        .execute(),
  },
  {
    name: 'ownBoards',
    columns: ['board.owner_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('board')
        .select(['id as board', 'language'])
        .where('owner_id', '=', person)
        .orderBy('id')
        .execute(),
  },
  {
    name: 'createdBoards',
    columns: ['board.created_by'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('board')
        .select(['id as board', sql<string>`to_char(created_on, 'YYYY-MM-DD')`.as('createdOn')])
        .where('created_by', '=', person)
        .orderBy('id')
        .execute(),
  },
  {
    name: 'teams',
    columns: ['team_member.account_id', 'project_access.account_id'],
    isPrivate: false,
    read: async (database: Database, person: Id, isVisible: VisibleBoards): Promise<unknown> => ({
      memberships: await database
        .selectFrom('team_member')
        .innerJoin('team', 'team.id', 'team_member.team_id')
        .select(['team.id as team', 'team.name', 'team_member.role'])
        .where('team_member.account_id', '=', person)
        .orderBy('team.name')
        .execute(),
      projects: await projectsOf(database, person, isVisible),
    }),
  },
  {
    name: 'access',
    columns: ['board_access.account_id'],
    isPrivate: false,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('board_access')
        .select(['board_id as board', 'access_right as right'])
        .where('account_id', '=', person)
        .orderBy('board_id')
        .execute(),
  },
  {
    name: 'links',
    columns: ['share_link.created_by'],
    isPrivate: false,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('share_link')
        .select([
          'board_id as board',
          'access_right as right',
          'created_at as createdAt',
          'expires_at as expiresAt',
          'view_only_from as viewOnlyFrom',
          'unused_until as unusedUntil',
          'revoked_at as revokedAt',
        ])
        .where('created_by', '=', person)
        .orderBy('created_at')
        .execute(),
  },
  {
    name: 'usedLinks',
    columns: ['share_link_use.account_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('share_link_use')
        .innerJoin('share_link', 'share_link.id', 'share_link_use.link_id')
        .select(['share_link.board_id as board', 'share_link_use.used_at as usedAt'])
        .where('share_link_use.account_id', '=', person)
        .orderBy('share_link_use.used_at')
        .execute(),
  },
  {
    name: 'facilitatedBoards',
    columns: ['board_facilitator.person_id', 'workshop.moderator_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('board_facilitator')
        .select('board_id as board')
        .where('person_id', '=', person)
        .union(
          database
            .selectFrom('workshop')
            .select('board_id as board')
            .where('moderator_id', '=', person),
        )
        .execute(),
  },
  {
    name: 'hiddenContents',
    columns: ['withheld_part.hidden_by'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('withheld_part')
        .select(['board_id as board', 'id as object'])
        .where('hidden_by', '=', person)
        .orderBy('board_id')
        .orderBy('id')
        .execute(),
  },
  {
    name: 'administration',
    columns: [
      'audit_event.actor_id',
      'audit_event.target_id',
      'audit_event.before',
      'audit_event.after',
      'deletion_order.ordered_by',
      'deletion_order.target',
      'admin_visit.account_id',
    ],
    isPrivate: false,
    // Says whether the person has done it or is affected, but not who else.
    read: async (database: Database, person: Id): Promise<unknown> => ({
      events: await eventsOf(database, person),
      deletions: await database
        .selectFrom('deletion_order')
        .select(['kind', 'ordered_at as orderedAt', 'finished_at as finishedAt'])
        .where((order) =>
          order.or([order('ordered_by', '=', person), order('target', '=', person)]),
        )
        .orderBy('ordered_at')
        .execute(),
      visits: await database
        .selectFrom('admin_visit')
        .select(['board_id as board', 'reason', 'until'])
        .where('account_id', '=', person)
        .execute(),
    }),
  },
  {
    name: 'boardEvents',
    columns: ['board_event.person_id', 'board_event.subject_id'],
    isPrivate: true,
    // Without names of boards and questions of votes.
    read: async (database: Database, person: Id): Promise<unknown> => {
      const rows = await database
        .selectFrom('board_event')
        .select((event) => [
          'board_id as board',
          'happened_at as at',
          event('person_id', '=', person).as('isOwnAction'),
          'happening',
        ])
        .where((event) =>
          event.or([event('person_id', '=', person), event('subject_id', '=', person)]),
        )
        .orderBy('happened_at')
        .execute();
      return rows.map(({ happening: { kind }, ...event }) => ({ ...event, kind }));
    },
  },
  {
    name: 'versions',
    columns: ['board_version.created_by'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('board_version')
        .select(['board_id as board', 'kind', 'created_at as createdAt'])
        .where('created_by', '=', person)
        .orderBy('created_at')
        .execute(),
  },
  {
    name: 'templates',
    columns: ['template.created_by', 'template.owner_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('template')
        .select((template) => [
          'name',
          'created_at as createdAt',
          template('owner_id', 'is not', null).as('isPersonal'),
        ])
        .where((template) =>
          template.or([template('created_by', '=', person), template('owner_id', '=', person)]),
        )
        .orderBy('created_at')
        .execute(),
  },
  {
    name: 'boardNames',
    columns: [],
    isPrivate: true,
    // An entry can also keep somebody out, and then the name must not tell what the board is about.
    read: (database: Database, person: Id, isVisible: VisibleBoards): Promise<unknown> =>
      database
        .selectFrom('board')
        .select(['id as board', 'name'])
        .where((board) =>
          board.or([
            board('owner_id', '=', person),
            board(
              'id',
              'in',
              board.selectFrom('board_access').select('board_id').where('account_id', '=', person),
            ),
          ]),
        )
        .where(isVisible)
        .orderBy('id')
        .execute(),
  },
  {
    name: 'visits',
    columns: ['board_visit.account_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('board_visit')
        .select(['board_id as board', 'visited_at as visitedAt', 'view'])
        .where('account_id', '=', person)
        .orderBy('visited_at')
        .execute(),
  },
  {
    name: 'favorites',
    columns: ['favorite.account_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('favorite')
        .select('board_id as board')
        .where('account_id', '=', person)
        .orderBy('board_id')
        .execute(),
  },
  {
    // Boards somebody has asked for would tell the administration what the person is looking for.
    name: 'accessRequests',
    columns: ['access_request.account_id'],
    isPrivate: true,
    // An answer would tell the person that there is such a board, so the file only says that it is missing.
    read: (database: Database, person: Id): Promise<unknown> =>
      database
        .selectFrom('access_request')
        .select(['asked_for as askedFor', 'asked_at as askedAt'])
        .where('account_id', '=', person)
        .orderBy('asked_at')
        .execute(),
  },
  {
    name: 'invitations',
    columns: ['invitation_count.account_id'],
    isPrivate: false,
    read: async (database: Database, person: Id): Promise<unknown> => {
      const row = await database
        .selectFrom('invitation_count')
        .select(['counted_from as countedFrom', 'invitations', 'not_found as notFound'])
        .where('account_id', '=', person)
        .executeTakeFirst();
      return row ?? null;
    },
  },
  ...personalWork,
];
