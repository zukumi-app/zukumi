import { z } from 'zod';
import { idSchema } from './base.ts';
import { shownPlaceSchema } from './kinds/definition.ts';
import { personRefSchema } from './http.ts';
import { limits } from './limits.ts';

// Comments

const textPartSchema = z.strictObject({
  type: z.literal('text'),
  /** Several lines, but no other control characters and no half surrogate pairs. */
  text: z
    .string()
    .min(1)
    .regex(/^(?:\n|[^\p{Cc}\p{Cs}])*$/u),
});

const mentionPartSchema = z.strictObject({ type: z.literal('mention'), person: idSchema });

/** Plain text with mentions. It contains ids and never names, because names can change. */
export type CommentBody = (z.infer<typeof textPartSchema> | z.infer<typeof mentionPartSchema>)[];

export const commentBodySchema: z.ZodType<CommentBody> = z
  .array(z.discriminatedUnion('type', [textPartSchema, mentionPartSchema]))
  .max(limits.commentParts)
  .refine((parts) => parts.some((part) => part.type === 'mention' || /\S/.test(part.text)))
  .refine((parts) => commentLength(parts) <= limits.commentCharacters);

/** A mention counts like one character, whatever the name of the person is. */
export function commentLength(body: CommentBody): number {
  return body.reduce((sum, part) => sum + (part.type === 'text' ? part.text.length : 1), 0);
}

export const threadAnchorSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('object'), object: idSchema }),
  z.object({ type: z.literal('point'), at: shownPlaceSchema }),
]);

export type ThreadAnchor = z.infer<typeof threadAnchorSchema>;

export const commentSchema = z.object({
  id: idSchema,
  author: idSchema,
  at: z.iso.datetime(),
  isEdited: z.boolean(),
  /** `null`: deleted. */
  body: commentBodySchema.nullable(),
});

export type Comment = z.infer<typeof commentSchema>;

export const threadSchema = z.object({
  id: idSchema,
  /** Of two versions of a thread, the higher one is right, in whatever order they arrive. */
  version: z.int().min(1),
  anchor: threadAnchorSchema,
  isResolved: z.boolean(),
  /** Oldest first. At least one of them is not deleted. */
  comments: z.array(commentSchema),
});

export type Thread = z.infer<typeof threadSchema>;

/** Names for the authors and mentions. Nobody has a name for somebody who has left. */
export const peopleSchema = z.array(personRefSchema);

export const unreadSchema = z.object({ unread: z.int().min(0) });

export type Unread = z.infer<typeof unreadSchema>;

// Live messages

export const talkServerMessages = [
  /** Changed threads as a whole. The same message for everybody on the board. */
  z.object({
    type: z.literal('threads'),
    threads: z.array(threadSchema),
    /** Gone, because the object or the last comment is deleted. Both can come back. */
    removed: z.array(idSchema),
    people: peopleSchema,
  }),
  /**
   * Unread notifications of the person. The first one follows the catch-up. Whoever loads the
   * comments after it misses no change.
   */
  unreadSchema.extend({ type: z.literal('notified') }),
] as const;
