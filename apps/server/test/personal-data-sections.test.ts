import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { personalDataSections, type VisibleBoards } from '../src/administration/personal-data.ts';
import { connect, type Database } from '../src/database/database.ts';
import { ownerFrom } from '../src/rounds/owner.ts';
import { richText } from './support/changes.ts';
import { createDemoDatabase } from './support/server.ts';

const at = new Date('2026-12-01T10:00:00.000Z');
const later = new Date('2026-12-02T10:00:00.000Z');
const view = { center: { x: 1, y: 2 }, zoom: 1 };
const foreignWords = 'Words of somebody else';
const [person, other, organization]: [Id, Id, Id] = [randomUUID(), randomUUID(), randomUUID()];
const [shared, team, project, vote, round]: [Id, Id, Id, Id, Id] = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
];
/** Somebody has shut the person out of both. */
const [closed, closedProject]: [Id, Id] = [randomUUID(), randomUUID()];
let database: Database;

beforeAll(async () => {
  database = connect(await createDemoDatabase());
  await insert('organization', { id: organization, name: 'Club house', default_language: 'en' });
  for (const id of [person, other]) await addAccount(id);
  await insert('board', board(shared, other, 'Shared plans'), board(closed, other, foreignWords));
  await insert('team', {
    ...{ id: team, organization_id: organization, name: 'Club', color: 'ocean', sign: 'leaf' },
    created_at: at,
  });
  await insert(
    'project',
    { id: project, team_id: team, name: 'Spring' },
    { id: closedProject, team_id: team, name: foreignWords },
  );
  await insert('vote', {
    ...{ id: vote, board_id: shared, question: 'Which?', per_person: 3, per_object: 2 },
    ...{ guests_may_vote: false, started_at: at },
  });
  await insert('round', {
    ...{ id: round, board_id: shared, rect: { x: 0, y: 0, width: 1, height: 1 } },
    ...{ names: 'shown', others: 'sheets', starts_at: at, attempts: 0 },
    pointers_at: { x: 0, y: 0 },
  });
});

afterAll(async () => {
  await database.destroy();
});

/** Leaves the columns it does not name to their defaults. */
async function insert(table: string, ...rows: readonly Record<string, unknown>[]): Promise<void> {
  for (const row of rows) {
    const columns = sql.join(Object.keys(row).map((column) => sql.ref(column)));
    await sql`
      insert into ${sql.table(table)} (${columns})
      select ${columns} from jsonb_populate_record(
        null::${sql.table(table)}, ${JSON.stringify(row)}::jsonb
      )
    `.execute(database);
  }
}

function addAccount(id: Id): Promise<void> {
  const name = id === person ? 'Aylin Torun' : 'Somebody Else';
  return insert('account', {
    ...{ id, organization_id: organization, issuer: 'demo', subject: id, display_name: name },
    ...{ email: `${id}@example.org`, color: 'ocean', role: 'member', created_at: at },
  });
}

function board(id: Id, owner: Id, name: string): Record<string, unknown> {
  return {
    ...{ id, organization_id: organization, owner_id: owner, created_by: owner, name },
    ...{ language: 'en', epoch: randomUUID(), creation_key: randomUUID() },
    created_on: '2026-03-04',
  };
}

/** Ids in the order of the database. */
const byId = (a: string, b: string) => (a < b ? -1 : 1);
const hexOf = (bytes: Buffer) => `\\x${bytes.toString('hex')}`;
const wordsOf = (whom: Id, words: string) => (whom === person ? words : foreignWords);
const theOther = (whom: Id) => (whom === person ? other : person);

interface Section {
  /** The same for both people, so that a section that mixes them up shows it. */
  readonly fill?: (whom: Id) => Promise<void>;
  readonly expected: () => unknown;
}

const own = randomUUID();
const ids = Object.fromEntries(
  ['link', 'frame', 'object', 'note', 'gone', 'thread', 'comment', 'asked', 'task', 'figure'].map(
    (name) => [name, new Map([person, other].map((whom) => [whom, randomUUID()]))],
  ),
);
function idOf(name: string, whom: Id = person): Id {
  const id = ids[name]?.get(whom);
  if (id === undefined) throw new Error(`There is no ${name}`);
  return id;
}

const sections: Readonly<Record<string, Section>> = {
  account: {
    expected: () => ({
      ...{ id: person, name: 'Aylin Torun', email: `${person}@example.org`, issuer: 'demo' },
      ...{ subject: person, color: 'ocean', role: 'member' },
      ...{ createdAt: at, blockedAt: null, deletionAt: null },
    }),
  },
  preferences: {
    fill: (whom) =>
      insert('preference', {
        ...{ account_id: whom, updated_at: at },
        data: { colorScheme: wordsOf(whom, 'dark') },
      }),
    expected: () => ({ colorScheme: 'dark' }),
  },
  sessions: {
    fill: (whom) =>
      insert('session', {
        ...{ token_hash: hexOf(ownerFrom(whom)), account_id: whom, created_at: at },
        expires_at: later,
      }),
    expected: () => [{ createdAt: at, expiresAt: later }],
  },
  ownBoards: {
    fill: (whom) =>
      insert('board', board(whom === person ? own : randomUUID(), whom, wordsOf(whom, 'My plans'))),
    expected: () => [{ board: own, language: 'en' }],
  },
  createdBoards: { expected: () => [{ board: own, createdOn: '2026-03-04' }] },
  teams: {
    fill: async (whom) => {
      const role = whom === person ? 'member' : 'owner';
      await insert('team_member', { team_id: team, account_id: whom, role });
      const right = whom === person ? 'view' : 'full';
      await insert('project_access', {
        ...{ project_id: project, account_id: whom, access_right: right },
      });
      if (whom === other) return;
      await insert('project_access', {
        ...{ project_id: closedProject, account_id: whom, access_right: 'none' },
      });
    },
    expected: () => ({
      memberships: [{ team, name: 'Club', role: 'member' }],
      projects: [
        { project, name: 'Spring', right: 'view' },
        { project: closedProject, right: 'none' },
      ].toSorted((a, b) => byId(a.project, b.project)),
    }),
  },
  access: {
    fill: async (whom) => {
      await insert('board_access', {
        ...{ board_id: shared, account_id: whom, access_right: whom === person ? 'edit' : 'full' },
      });
      if (whom === other) return;
      await insert('board_access', { board_id: closed, account_id: whom, access_right: 'none' });
    },
    expected: () =>
      [
        { board: shared, right: 'edit' },
        { board: closed, right: 'none' },
      ].toSorted((a, b) => byId(a.board, b.board)),
  },
  links: {
    fill: async (whom) => {
      await insert('share_link', {
        ...{ id: idOf('link', whom), board_id: shared, token_hash: hexOf(ownerFrom(whom)) },
        ...{ access_right: whom === person ? 'view' : 'edit', created_by: whom },
        ...{ created_at: at, expires_at: later },
      });
    },
    expected: () => [
      { board: shared, right: 'view', createdAt: at, expiresAt: later, revokedAt: null },
    ],
  },
  usedLinks: {
    fill: (whom) =>
      insert('share_link_use', {
        ...{ link_id: idOf('link', whom), account_id: whom, used_at: whom === person ? at : later },
      }),
    expected: () => [{ board: shared, usedAt: at }],
  },
  facilitatedBoards: {
    fill: async (whom) => {
      if (whom === person) {
        await insert('board_facilitator', { board_id: shared, person_id: whom });
        await insert('workshop', { board_id: shared, moderator_id: whom });
      } else await insert('board_facilitator', { board_id: own, person_id: whom });
    },
    expected: () => [{ board: shared }],
  },
  hiddenContents: {
    fill: (whom) =>
      insert('withheld_part', {
        ...{ board_id: shared, id: idOf('frame', whom), type: 'frame', hidden_by: whom, seq: 1 },
        ...{ detached: [], secret_pictures: [] },
      }),
    expected: () => [{ board: shared, object: idOf('frame') }],
  },
  administration: {
    fill: async (whom) => {
      const event = { target_type: 'board', target_id: shared, happened_at: at };
      if (whom === person) {
        await insert('audit_event', {
          ...{ ...event, id: randomUUID(), actor_id: whom, action: 'board.access_changed' },
          after: { person: other, value: 'edit' },
        });
      } else {
        await insert(
          'audit_event',
          {
            ...{ id: randomUUID(), happened_at: later, actor_id: whom, target_type: 'account' },
            ...{
              target_id: person,
              action: 'account.role_changed',
              before: 'guest',
              after: 'member',
            },
          },
          {
            ...event,
            id: randomUUID(),
            actor_id: whom,
            action: 'board.exported',
            after: foreignWords,
          },
        );
      }
      await insert('deletion_order', {
        ...{ id: randomUUID(), kind: whom === person ? 'objects' : 'board', target: shared },
        ...{ board_id: shared, objects: [randomUUID()], ordered_by: whom, ordered_at: at },
        ...{ finished_at: later, attempts: 0 },
      });
      await insert('admin_visit', {
        ...{ board_id: shared, account_id: whom, until: later },
        reason: whom === person ? 'legal' : 'security',
      });
    },
    expected: () => ({
      events: [
        {
          ...{ at, action: 'board.access_changed', isOwnAction: true, isAffected: false },
          ...{ before: null, after: 'edit' },
        },
        {
          ...{ at: later, action: 'account.role_changed', isOwnAction: false, isAffected: true },
          ...{ before: 'guest', after: 'member' },
        },
      ],
      deletions: [{ kind: 'objects', orderedAt: at, finishedAt: later }],
      visits: [{ board: shared, reason: 'legal', until: later }],
    }),
  },
  boardEvents: {
    fill: (whom) =>
      insert('board_event', {
        ...{ id: randomUUID(), board_id: shared, person_id: whom },
        ...(whom === person
          ? { happened_at: at, happening: { kind: 'renamed', name: foreignWords } }
          : {
              ...{ happened_at: later, subject_id: person },
              happening: { kind: 'access_changed', right: 'edit' },
            }),
      }),
    expected: () => [
      { board: shared, at, isOwnAction: true, kind: 'renamed' },
      { board: shared, at: later, isOwnAction: false, kind: 'access_changed' },
    ],
  },
  versions: {
    fill: (whom) =>
      insert('board_version', {
        ...{ id: randomUUID(), board_id: shared, seq: 1, created_by: whom, objects: [] },
        ...{ kind: 'named', name: foreignWords, created_at: whom === person ? at : later },
      }),
    expected: () => [{ board: shared, kind: 'named', createdAt: at }],
  },
  templates: {
    fill: async (whom) => {
      const template = (name: string, isPersonal: boolean, createdAt: Date) =>
        insert('template', {
          ...{ id: randomUUID(), organization_id: organization, created_by: whom, name },
          ...{ owner_id: isPersonal ? whom : null, created_at: createdAt },
          ...{ objects: [], preview: [], steps: [] },
        });
      await template(wordsOf(whom, 'For myself'), true, at);
      await template(wordsOf(whom, 'For all'), false, later);
    },
    expected: () => [
      { name: 'For myself', createdAt: at, isPersonal: true },
      { name: 'For all', createdAt: later, isPersonal: false },
    ],
  },
  boardNames: {
    expected: () =>
      [
        { board: own, name: 'My plans' },
        { board: shared, name: 'Shared plans' },
      ].toSorted((a, b) => byId(a.board, b.board)),
  },
  visits: {
    fill: (whom) =>
      insert('board_visit', {
        ...{ board_id: shared, account_id: whom, view },
        visited_at: whom === person ? at : later,
      }),
    expected: () => [{ board: shared, visitedAt: at, view }],
  },
  favorites: {
    fill: (whom) =>
      insert('favorite', { board_id: whom === person ? shared : own, account_id: whom }),
    expected: () => [{ board: shared }],
  },
  accessRequests: {
    fill: (whom) =>
      insert('access_request', {
        ...{ id: randomUUID(), account_id: whom, asked_for: idOf('asked', whom) },
        ...{ day: '2026-12-01', asked_at: at, answered_at: later },
      }),
    // Without the answer, which would tell that there is such a board.
    expected: () => [{ askedFor: idOf('asked'), askedAt: at }],
  },
  invitations: {
    fill: (whom) =>
      insert('invitation_count', {
        ...{ account_id: whom, counted_from: at, invitations: whom === person ? 3 : 7 },
        not_found: 1,
      }),
    expected: () => ({ countedFrom: at, invitations: 3, notFound: 1 }),
  },
  presenterNotes: {
    fill: (whom) =>
      insert('presenter_note', {
        ...{ board_id: shared, frame_id: idOf('frame'), person_id: whom },
        text: wordsOf(whom, 'Speak slowly'),
      }),
    expected: () => [{ board: shared, frame: idOf('frame'), text: 'Speak slowly' }],
  },
  openVotes: {
    fill: async (whom) => {
      const object = idOf('object', whom);
      await insert('vote_choice', { vote_id: vote, person_id: whom, object_id: object, votes: 2 });
      await insert('vote_done', { vote_id: vote, person_id: whom });
    },
    expected: () => ({
      choices: [{ vote, object: idOf('object'), votes: 2 }],
      finished: [{ vote }],
    }),
  },
  hiddenNotes: {
    fill: async (whom) => {
      await insert('hidden_note', {
        ...{ round_id: round, id: idOf('note', whom), owner: hexOf(ownerFrom(whom)), version: 1 },
        ...{ place: {}, look: {}, content: richText(wordsOf(whom, 'Still hidden')) },
      });
      await insert('round_done', { round_id: round, person_id: whom });
    },
    expected: () => ({
      notes: [{ round, id: idOf('note'), text: 'Still hidden' }],
      finished: [{ round }],
    }),
  },
  reactions: {
    fill: (whom) =>
      insert('note_reaction', {
        ...{ board_id: shared, object_id: idOf('object', whom), person_id: whom },
        emoji: whom === person ? 'heart' : 'star',
      }),
    expected: () => [{ object: idOf('object'), emoji: 'heart' }],
  },
  writtenNotes: {
    fill: async (whom) => {
      const note = (id: Id, words: string) => ({
        ...{ id, kind: 'note', props: { author: whom } },
        texts: { text: { content: richText(wordsOf(whom, words)) } },
      });
      await insert('board_snapshot', {
        ...{ board_id: whom === person ? shared : own, seq: 1, created_at: at },
        objects: [
          note(idOf('note', whom), 'My own thought'),
          { id: idOf('task', whom), kind: 'shape', props: { assignee: whom }, texts: {} },
          { id: idOf('figure', whom), kind: 'person_figure', props: { person: whom }, texts: {} },
        ],
      });
      await insert('deleted_object', {
        ...{ board_id: shared, object_id: idOf('gone', whom), seq: 1, deleted_at: at },
        object: note(idOf('gone', whom), 'Thought better of it'),
      });
      if (whom === other) return;
      // Others go on writing in it, which the person must not learn.
      const left = {
        ...note(randomUUID(), ''),
        texts: { text: { content: richText(foreignWords) } },
      };
      await insert('board_snapshot', {
        ...{ board_id: closed, seq: 1, created_at: at, objects: [left] },
      });
      await insert('deleted_object', {
        ...{ board_id: closed, object_id: randomUUID(), seq: 1, deleted_at: at, object: left },
      });
    },
    expected: () => [
      { board: shared, id: idOf('note'), isDeleted: false, text: 'My own thought' },
      { board: shared, id: idOf('gone'), isDeleted: true, text: 'Thought better of it' },
      { board: closed, notes: 2 },
    ],
  },
  objectInfo: {
    fill: async (whom) => {
      await insert('object_info', {
        ...{ board_id: shared, object_id: idOf('task', whom), created_at: at, created_by: whom },
        // Only the own part may be given to the person.
        ...{ changed_at: later, changed_by: theOther(whom) },
      });
      await insert('object_info', {
        ...{ board_id: closed, object_id: randomUUID(), created_at: at, created_by: whom },
      });
    },
    expected: () => {
      const known = [
        { board: shared, object: idOf('task'), createdAt: at, changedAt: null },
        { board: shared, object: idOf('task', other), createdAt: null, changedAt: later },
      ].toSorted((one, two) => (one.object < two.object ? -1 : 1));
      // Like with notes, a board the person may not open only gives the number.
      const counted = [{ board: closed, objects: 1 }];
      return shared < closed ? [...known, ...counted] : [...counted, ...known];
    },
  },
  assignments: {
    expected: () => [
      { board: shared, id: idOf('figure'), kind: 'person_figure', isDeleted: false },
      { board: shared, id: idOf('task'), kind: 'shape', isDeleted: false },
    ],
  },
  comments: {
    fill: async (whom) => {
      const thread = idOf('thread', whom);
      await insert('comment_thread', {
        ...{ id: thread, board_id: shared, place: { x: 0, y: 0 }, created_at: at, version: 1 },
      });
      await insert('comment', {
        ...{ id: idOf('comment', whom), thread_id: thread, author_id: whom, created_at: at },
        body: [
          { type: 'text', text: wordsOf(whom, 'My own words') },
          { type: 'mention', person: theOther(whom) },
        ],
        // Somebody else has deleted it.
        ...{ deleted_at: whom === person ? at : later, deleted_by: theOther(whom) },
      });
      await insert('comment_read', { person_id: whom, thread_id: thread, read_until: at });
    },
    expected: () => ({
      written: [
        {
          ...{
            board: shared,
            thread: idOf('thread'),
            createdAt: at,
            editedAt: null,
            deletedAt: at,
          },
          body: [{ type: 'text', text: 'My own words' }, { type: 'mention' }],
        },
      ],
      deleted: [{ thread: idOf('thread', other), deletedAt: later }],
      read: [{ thread: idOf('thread'), readUntil: at }],
    }),
  },
  notifications: {
    fill: (whom) =>
      insert('notification', {
        ...{ id: randomUUID(), person_id: whom, actor_id: theOther(whom), board_id: shared },
        ...(whom === person
          ? { kind: 'mention', created_at: at, read_at: later }
          : { kind: 'invited', created_at: later }),
      }),
    expected: () => ({
      received: [{ kind: 'mention', board: shared, createdAt: at, readAt: later }],
      caused: [{ kind: 'invited', board: shared, createdAt: later }],
    }),
  },
};

it('VWC-04 AK2: with a new section in the file should say here what it contains', () => {
  expect(Object.keys(sections)).toEqual(personalDataSections.map(({ name }) => name));
});

it('VWC-04 AK2: with everything stored about two people should give each section of one, complete and without the other', async () => {
  for (const { fill } of Object.values(sections)) {
    await fill?.(person);
    await fill?.(other);
  }

  // The rule for rights has tests of its own.
  const isVisible: VisibleBoards = (query) => query('board.id', '<>', closed);
  const file: Record<string, unknown> = {};
  for (const section of personalDataSections) {
    file[section.name] = await section.read(database, person, isVisible);
  }

  expect(file).toEqual(
    Object.fromEntries(Object.entries(sections).map(([name, { expected }]) => [name, expected()])),
  );
  expect(JSON.stringify(file)).not.toMatch(new RegExp(`${other}|${foreignWords}|Somebody Else`));
});
