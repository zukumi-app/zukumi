import { isGuest, plainText, type Id, type ObjectKind, type RichText } from '@zukumi/model';
import { sql, type Expression, type ExpressionBuilder, type SqlBool } from 'kysely';
import type { RecordedValue } from '../audit/audit-event.ts';
import type { Database, Tables } from '../database/database.ts';
import { ownerFrom } from '../rounds/owner.ts';

/** Boards of a query that the person may look at right now. */
export type VisibleBoards = (board: ExpressionBuilder<Tables, 'board'>) => Expression<SqlBool>;

export interface PersonalDataSection {
  readonly name: string;
  /** Columns with the id of the person this section covers. */
  readonly columns: readonly string[];
  /** Only the person may see it, not even the administration. */
  readonly isPrivate: boolean;
  read(database: Database, person: Id, isVisible: VisibleBoards): Promise<unknown>;
}

/** From the snapshots, so what has happened in the last minutes can be missing. */
const storedObjects = sql`(
  select board_id, jsonb_array_elements(objects) as object, false as is_deleted
  from board_snapshot
  union all
  select board_id, object, true from deleted_object
)`;

/** Everything that is stored about a person, one section for each kind of data. */
export const personalDataSections: readonly PersonalDataSection[] = [
  {
    name: 'account',
    columns: ['account.id'],
    isPrivate: false,
    read: (database, person) =>
      database
        .selectFrom('account')
        .select([
          'id',
          'display_name as name',
          'email',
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
    // Some of them hint at the person's health.
    name: 'preferences',
    columns: ['preference.account_id'],
    isPrivate: true,
    read: async (database, person) => {
      const row = await database
        .selectFrom('preference')
        .select('data')
        .where('account_id', '=', person)
        .executeTakeFirst();
      return row?.data ?? {};
    },
  },
  {
    name: 'sessions',
    columns: ['session.account_id'],
    isPrivate: true,
    read: (database, person) =>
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
    read: (database, person) =>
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
    read: (database, person) =>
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
    read: async (database, person, isVisible) => ({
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
    read: (database, person) =>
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
    read: (database, person) =>
      database
        .selectFrom('share_link')
        .select([
          'board_id as board',
          'access_right as right',
          'created_at as createdAt',
          'expires_at as expiresAt',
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
    read: (database, person) =>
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
    read: (database, person) =>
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
    read: (database, person) =>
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
    read: async (database, person) => ({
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
    read: async (database, person) => {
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
    read: (database, person) =>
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
    read: (database, person) =>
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
    read: (database, person, isVisible) =>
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
    read: (database, person) =>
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
    read: (database, person) =>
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
    read: (database, person) =>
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
    read: async (database, person) => {
      const row = await database
        .selectFrom('invitation_count')
        .select(['counted_from as countedFrom', 'invitations', 'not_found as notFound'])
        .where('account_id', '=', person)
        .executeTakeFirst();
      return row ?? null;
    },
  },
  {
    name: 'presenterNotes',
    columns: ['presenter_note.person_id'],
    isPrivate: true,
    read: (database, person) =>
      database
        .selectFrom('presenter_note')
        .select(['board_id as board', 'frame_id as frame', 'text'])
        .where('person_id', '=', person)
        .orderBy('board_id')
        .orderBy('frame_id')
        .execute(),
  },
  {
    name: 'openVotes',
    columns: ['vote_choice.person_id', 'vote_done.person_id'],
    isPrivate: true,
    read: async (database, person) => ({
      choices: await database
        .selectFrom('vote_choice')
        .select(['vote_id as vote', 'object_id as object', 'votes'])
        .where('person_id', '=', person)
        .execute(),
      finished: await database
        .selectFrom('vote_done')
        .select('vote_id as vote')
        .where('person_id', '=', person)
        .execute(),
    }),
  },
  {
    name: 'hiddenNotes',
    columns: ['hidden_note.owner', 'round_done.person_id'],
    isPrivate: true,
    // Nobody can tell whose notes those of an anonymous round are, so they are missing here.
    read: async (database, person) => {
      const notes = await database
        .selectFrom('hidden_note')
        .select(['round_id as round', 'id', 'content'])
        .where('owner', '=', ownerFrom(person))
        .execute();
      return {
        notes: notes.map(({ content, ...note }) => ({
          ...note,
          text: content && plainText(content),
        })),
        finished: await database
          .selectFrom('round_done')
          .select('round_id as round')
          .where('person_id', '=', person)
          .execute(),
      };
    },
  },
  {
    name: 'reactions',
    columns: ['note_reaction.person_id'],
    isPrivate: true,
    read: (database, person) =>
      database
        .selectFrom('note_reaction')
        .select(['object_id as object', 'emoji'])
        .where('person_id', '=', person)
        .execute(),
  },
  {
    name: 'writtenNotes',
    columns: [],
    isPrivate: true,
    read: notesBy,
  },
  {
    name: 'objectInfo',
    columns: ['object_info.created_by', 'object_info.changed_by'],
    // The administration could tell from it when somebody works.
    isPrivate: true,
    read: objectInfoOf,
  },
  {
    name: 'assignments',
    columns: [],
    // With the own figure. The administration could count from it how much somebody has to do.
    isPrivate: true,
    read: async (database, person) => {
      const { rows } = await sql<{ board: Id; id: Id; kind: ObjectKind; isDeleted: boolean }>`
        select board_id as board, object ->> 'id' as id, object ->> 'kind' as kind,
          is_deleted as "isDeleted"
        from ${storedObjects} as stored
        where ${person} in (object #>> '{props,assignee}', object #>> '{props,person}')
        order by kind
      `.execute(database);
      return rows;
    },
  },
  {
    name: 'comments',
    columns: ['comment.author_id', 'comment.deleted_by', 'comment_read.person_id'],
    isPrivate: true,
    // Names which comments the person has deleted, but not what others wrote in them.
    read: async (database, person) => ({
      written: await commentsBy(database, person),
      deleted: await database
        .selectFrom('comment')
        .select(['thread_id as thread', 'deleted_at as deletedAt'])
        .where('deleted_by', '=', person)
        .orderBy('deleted_at')
        .execute(),
      read: await database
        .selectFrom('comment_read')
        .select(['thread_id as thread', 'read_until as readUntil'])
        .where('person_id', '=', person)
        .orderBy('read_until')
        .execute(),
    }),
  },
  {
    name: 'notifications',
    columns: ['notification.person_id', 'notification.actor_id'],
    isPrivate: true,
    // Without who has been told about a request for access, because nobody is if there is no such board.
    read: async (database, person) => ({
      received: await database
        .selectFrom('notification')
        .select(['kind', 'board_id as board', 'created_at as createdAt', 'read_at as readAt'])
        .where('person_id', '=', person)
        .orderBy('created_at')
        .execute(),
      caused: await database
        .selectFrom('notification')
        .select(['kind', 'board_id as board', 'created_at as createdAt'])
        .where('actor_id', '=', person)
        .where('kind', '<>', 'access_requested')
        .orderBy('created_at')
        .execute(),
    }),
  },
];

/**
 * Without the names of projects that are closed to the person. Whoever leads the team may read there
 * whatever the entry says. Guests nowhere learn which projects a team has.
 */
async function projectsOf(database: Database, person: Id, isVisible: VisibleBoards) {
  const projects = await database
    .selectFrom('project_access')
    .innerJoin('project', 'project.id', 'project_access.project_id')
    .innerJoin('account', 'account.id', 'project_access.account_id')
    .select((entry) => [
      'project.id as project',
      'project.name',
      'project_access.access_right as right',
      'account.role',
      entry
        .or([
          entry('project_access.access_right', '<>', 'none'),
          entry.exists(
            entry
              .selectFrom('board')
              .select('board.id')
              .whereRef('board.project_id', '=', 'project.id')
              .where(isVisible),
          ),
        ])
        .as('isOpen'),
    ])
    .where('project_access.account_id', '=', person)
    .orderBy('project.id')
    .execute();
  return projects.map(({ name, role, isOpen, ...project }) =>
    isOpen && !isGuest(role) ? { ...project, name } : project,
  );
}

/**
 * Notes as they are now, also with what others have changed in them. That is why a board the person
 * may not look at only gives their number.
 */
async function notesBy(database: Database, person: Id, isVisible: VisibleBoards) {
  const { rows } = await sql<{ board: Id; id: Id; isDeleted: boolean; content: RichText }>`
    select board_id as board, object ->> 'id' as id, is_deleted as "isDeleted",
      object #> '{texts,text,content}' as content
    from ${storedObjects} as stored
    where object #>> '{props,author}' = ${person}
  `.execute(database);
  const byBoard = Map.groupBy(rows, ({ board }) => board);
  if (byBoard.size === 0) return [];
  const open = await openAmong(database, [...byBoard.keys()], isVisible);
  return [...byBoard].flatMap(([board, notes]): object[] =>
    open.has(board)
      ? notes.map(({ content, ...note }) => ({ ...note, text: plainText(content) }))
      : [{ board, notes: notes.length }],
  );
}

/**
 * What the person has created or changed last. A board the person may not look at only gives the
 * number, and what is hidden right now would show that it exists.
 */
async function objectInfoOf(database: Database, person: Id, isVisible: VisibleBoards) {
  const rows = await database
    .selectFrom('object_info')
    .select((info) => [
      'board_id as board',
      'object_id as object',
      info
        .case()
        .when('created_by', '=', person)
        .then(info.ref('created_at'))
        .end()
        .as('createdAt'),
      info
        .case()
        .when('changed_by', '=', person)
        .then(info.ref('changed_at'))
        .end()
        .as('changedAt'),
    ])
    .where((info) => info.or([info('created_by', '=', person), info('changed_by', '=', person)]))
    .where((info) =>
      info.not(
        info.exists(
          info
            .selectFrom('withheld_object as hidden')
            .select('hidden.object_id')
            .whereRef('hidden.board_id', '=', 'object_info.board_id')
            .whereRef('hidden.object_id', '=', 'object_info.object_id'),
        ),
      ),
    )
    .orderBy('board_id')
    .orderBy('object_id')
    .execute();
  const byBoard = Map.groupBy(rows, ({ board }) => board);
  if (byBoard.size === 0) return [];
  const open = await openAmong(database, [...byBoard.keys()], isVisible);
  return [...byBoard].flatMap(([board, objects]): object[] =>
    open.has(board) ? objects : [{ board, objects: objects.length }],
  );
}

async function openAmong(
  database: Database,
  boards: readonly Id[],
  isVisible: VisibleBoards,
): Promise<ReadonlySet<Id>> {
  const visible = await database
    .selectFrom('board')
    .select('id')
    .where('id', 'in', boards)
    .where(isVisible)
    .execute();
  return new Set(visible.map(({ id }) => id));
}

async function eventsOf(database: Database, person: Id) {
  const isAffected = sql<boolean>`(
    target_id is not distinct from ${person}::uuid
    or coalesce(before ->> 'person', after ->> 'person') is not distinct from ${person}
    or before ->> 'id' is not distinct from ${person}
    or after ->> 'id' is not distinct from ${person}
  )`;
  const events = await database
    .selectFrom('audit_event')
    .select([
      'happened_at as at',
      'action',
      sql<boolean>`actor_id is not distinct from ${person}::uuid`.as('isOwnAction'),
      isAffected.as('isAffected'),
      'before',
      'after',
    ])
    .where((event) => event.or([event('actor_id', '=', person), isAffected]))
    .orderBy('happened_at')
    .execute();
  return events.map(({ before, after, ...event }) => ({
    ...event,
    before: withoutIds(before),
    after: withoutIds(after),
  }));
}

/** What somebody has got or lost, but not who it was. */
function withoutIds(value: RecordedValue | null) {
  if (typeof value !== 'object' || value === null) return value;
  if ('rights' in value) return value.rights.map(({ type, right }) => ({ type, right }));
  if ('person' in value) return value.value;
  return 'type' in value ? value.type : value;
}

async function commentsBy(database: Database, person: Id) {
  const comments = await database
    .selectFrom('comment')
    .innerJoin('comment_thread', 'comment_thread.id', 'comment.thread_id')
    .select([
      'comment_thread.board_id as board',
      'comment.thread_id as thread',
      'comment.body',
      'comment.created_at as createdAt',
      'comment.edited_at as editedAt',
      'comment.deleted_at as deletedAt',
    ])
    .where('comment.author_id', '=', person)
    .orderBy('comment.created_at')
    .execute();
  // Shows where the person has mentioned somebody, but not whom.
  return comments.map(({ body, ...comment }) => ({
    ...comment,
    body: body.map((part) => (part.type === 'mention' ? { type: part.type } : part)),
  }));
}
