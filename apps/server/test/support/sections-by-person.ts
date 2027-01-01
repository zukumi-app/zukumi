import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { ownerFrom } from '../../src/rounds/owner.ts';
import { richText } from './changes.ts';
import {
  at,
  later,
  foreignWords,
  person,
  other,
  shared,
  vote,
  round,
  closed,
  database,
  insert,
  hexOf,
  wordsOf,
  theOther,
  own,
  idOf,
  type Section,
} from './stored-person.ts';

export const sectionsByPerson: Readonly<Record<string, Section>> = {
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
      {
        board: shared,
        id: idOf('figure'),
        kind: 'person_figure',
        isDeleted: false,
        isRemoved: false,
      },
      { board: shared, id: idOf('task'), kind: 'shape', isDeleted: false, isRemoved: false },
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
  mails: {
    fill: async (whom) => {
      const [notification] = await notificationsOf(whom);
      await insert('outgoing_mail', {
        ...{ id: randomUUID(), notification_id: notification, attempts: 1 },
        ...{ created_at: whom === person ? at : later, next_attempt_at: later },
      });
      await insert('sent_mail', {
        ...{ mail_id: randomUUID(), person_id: whom, board_id: shared },
        sent_at: whom === person ? at : later,
      });
    },
    expected: () => ({
      waiting: [{ board: shared, createdAt: at }],
      sent: [{ board: shared, sentAt: at }],
    }),
  },
};

async function notificationsOf(whom: Id): Promise<Id[]> {
  const rows = await database
    .selectFrom('notification')
    .select('id')
    .where('person_id', '=', whom)
    .execute();
  return rows.map(({ id }) => id);
}
