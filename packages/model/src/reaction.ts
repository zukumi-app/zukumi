import { z } from 'zod';
import { idSchema } from './base.ts';
import { personRefSchema } from './http.ts';
import { limits } from './limits.ts';

/** Names instead of characters, so that every language can read them out. */
export const reactionEmojis = [
  'thumbs_up',
  'heart',
  'celebrate',
  'laugh',
  'idea',
  'question',
] as const;
export const reactionEmojiSchema = z.enum(reactionEmojis);
export type ReactionEmoji = z.infer<typeof reactionEmojiSchema>;

/** Reactions to one note. The own one is only for the person who asks. */
export const noteReactionsSchema = z.object({
  object: idSchema,
  counts: z.partialRecord(reactionEmojiSchema, z.int().min(1)),
  own: reactionEmojiSchema.nullable(),
});
export type NoteReactions = z.infer<typeof noteReactionsSchema>;

/** Notes without any reaction are missing. */
export const boardReactionsSchema = z.object({ notes: z.array(noteReactionsSchema) });
export type BoardReactions = z.infer<typeof boardReactionsSchema>;

export const noteReactionSchema = z.strictObject({ emoji: reactionEmojiSchema });
export type NoteReaction = z.infer<typeof noteReactionSchema>;

/** Who has reacted to a note, on request. */
export const reactingPeopleSchema = z.object({
  people: z.array(z.object({ person: personRefSchema, emoji: reactionEmojiSchema })),
});
export type ReactingPeople = z.infer<typeof reactingPeopleSchema>;

export const reactionsClearSchema = z.strictObject({
  /** Can be empty. The answer still tells whether anything can be cleared right now. */
  objects: z.array(idSchema).max(limits.clearedNotes),
  /** An undone step. Only the reactions it brought back are cleared again. */
  repeated: idSchema.optional(),
});
export type ReactionsClear = z.infer<typeof reactionsClearSchema>;

/** Brings the cleared reactions back when it is undone. */
export const clearedReactionsSchema = z.object({ id: idSchema });
export type ClearedReactions = z.infer<typeof clearedReactionsSchema>;
