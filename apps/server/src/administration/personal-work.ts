import { plainText, type Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import { ownerFrom } from '../rounds/owner.ts';
import { assignmentsOf } from './assignments.ts';
import {
  notesBy,
  objectInfoOf,
  commentsBy,
  type PersonalDataSection,
} from './personal-data-rows.ts';

/** What the person has written and chosen on boards. */
export const personalWork: readonly PersonalDataSection[] = [
  {
    name: 'presenterNotes',
    columns: ['presenter_note.person_id'],
    isPrivate: true,
    read: (database: Database, person: Id): Promise<unknown> =>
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
    read: async (database: Database, person: Id): Promise<unknown> => ({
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
    read: async (database: Database, person: Id): Promise<unknown> => {
      const notes = await database
        .selectFrom('hidden_note')
        .select(['round_id as round', 'id', 'content'])
        .where('owner', '=', ownerFrom(person))
        .execute();
      return {
        notes: notes.map(({ content, ...note }) => ({
          ...note,
          text: content === null ? null : plainText(content),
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
    read: (database: Database, person: Id): Promise<unknown> =>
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
    // The administration could count from it how much somebody has to do.
    isPrivate: true,
    read: assignmentsOf,
  },
  {
    name: 'comments',
    columns: ['comment.author_id', 'comment.deleted_by', 'comment_read.person_id'],
    isPrivate: true,
    // Names which comments the person has deleted, but not what others wrote in them.
    read: async (database: Database, person: Id): Promise<unknown> => ({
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
    read: async (database: Database, person: Id): Promise<unknown> => ({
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
  {
    name: 'mails',
    columns: ['outgoing_mail.notification_id', 'sent_mail.person_id'],
    isPrivate: true,
    read: async (database: Database, person: Id): Promise<unknown> => ({
      waiting: await database
        .selectFrom('outgoing_mail')
        .innerJoin('notification', 'notification.id', 'outgoing_mail.notification_id')
        .select(['notification.board_id as board', 'outgoing_mail.created_at as createdAt'])
        .where('notification.person_id', '=', person)
        .orderBy('outgoing_mail.created_at')
        .execute(),
      sent: await database
        .selectFrom('sent_mail')
        .select(['board_id as board', 'sent_at as sentAt'])
        .where('person_id', '=', person)
        .where('sent_at', 'is not', null)
        .orderBy('sent_at')
        .execute(),
    }),
  },
];
