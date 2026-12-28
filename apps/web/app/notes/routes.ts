import type { Id } from '@zukumi/model';
import {
  boardReactionsSchema,
  noteReactionsSchema,
  reactingPeopleSchema,
  type NoteReactions,
  type ReactingPeople,
  type ReactionEmoji,
} from '@zukumi/model/service';
import { request } from '../api/request';
import { whenSaved } from '../connection/saved-objects';

function pathOf(board: Id, note?: Id): string {
  const path = `/api/boards/${board}/reactions`;
  return note === undefined ? path : `${path}/${note}`;
}

export async function loadReactions(board: Id): Promise<NoteReactions[]> {
  return (await request(boardReactionsSchema, pathOf(board))).notes;
}

/** Without an emoji the person takes the reaction back. */
export async function react(
  board: Id,
  note: Id,
  emoji: ReactionEmoji | null,
): Promise<NoteReactions> {
  await whenSaved(note, 'waits');
  return request(
    noteReactionsSchema,
    pathOf(board, note),
    emoji === null ? { method: 'DELETE' } : { method: 'PUT', body: { emoji } },
  );
}

export async function loadReactingPeople(board: Id, note: Id): Promise<ReactingPeople['people']> {
  return (await request(reactingPeopleSchema, pathOf(board, note))).people;
}
