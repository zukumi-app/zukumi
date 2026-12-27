import { z } from 'zod';
import { idSchema, type Id } from './base.ts';
import { shownPlaceSchema } from './kinds/definition.ts';
import { personRefSchema } from './http.ts';
import { limits } from './limits.ts';
import { notificationKinds } from './notification-kinds.ts';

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

export function mentionedIn(body: CommentBody): Id[] {
  const people = body.flatMap((part) => (part.type === 'mention' ? [part.person] : []));
  return [...new Set(people)];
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
const peopleSchema = z.array(personRefSchema);

export const boardCommentsSchema = z.object({
  threads: z.array(threadSchema),
  people: peopleSchema,
  /** By thread, up to when the person has read it. Nobody else ever learns this. */
  readUntil: z.record(idSchema, z.iso.datetime()),
});
export type BoardComments = z.infer<typeof boardCommentsSchema>;

/** The browser chooses the ids, so that it can repeat a request. */
export const threadCreateSchema = z.strictObject({
  id: idSchema,
  comment: idSchema,
  anchor: threadAnchorSchema,
  body: commentBodySchema,
});
export type ThreadCreate = z.infer<typeof threadCreateSchema>;

export const commentCreateSchema = z.strictObject({ id: idSchema, body: commentBodySchema });
export type CommentCreate = z.infer<typeof commentCreateSchema>;

export const commentPatchSchema = z.strictObject({ body: commentBodySchema });
export type CommentPatch = z.infer<typeof commentPatchSchema>;

export const resolvedChangeSchema = z.strictObject({ isResolved: z.boolean() });
export type ResolvedChange = z.infer<typeof resolvedChangeSchema>;

/** Time of the last comment the person has seen. */
export const readMarkSchema = z.strictObject({ until: z.iso.datetime() });
export type ReadMark = z.infer<typeof readMarkSchema>;

// Notifications

/** Says what has happened and where, never what somebody has written. */
export const notificationSchema = z.object({
  id: idSchema,
  kind: z.enum(notificationKinds),
  at: z.iso.datetime(),
  isRead: z.boolean(),
  board: z.object({ id: idSchema, name: z.string() }),
  target: z.object({
    object: idSchema.exactOptional(),
    thread: idSchema.exactOptional(),
    comment: idSchema.exactOptional(),
  }),
  /** `null` if it is not told, or if the person has left. */
  by: personRefSchema.nullable(),
  /** The request it is about, as long as it is open and the reader may answer it. */
  request: idSchema.exactOptional(),
  /**
   * For the administration, which cannot open the board: the team in which nobody can answer a request
   * until it has an owner again.
   */
  teamWithoutOwner: idSchema.exactOptional(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const unreadSchema = z.object({ unread: z.int().min(0) });
export type Unread = z.infer<typeof unreadSchema>;

function isOfKnownKind(entry: unknown): boolean {
  if (typeof entry !== 'object' || entry === null || !('kind' in entry)) return true;
  return notificationKinds.some((kind) => kind === entry.kind);
}

export const notificationPageSchema = unreadSchema.extend({
  // A newer server may send kinds this version has no words for.
  items: z.preprocess(
    (entries) => (Array.isArray(entries) ? entries.filter(isOfKnownKind) : entries),
    z.array(notificationSchema),
  ),
  next: z.string().nullable(),
});
export type NotificationPage = z.infer<typeof notificationPageSchema>;

/** Single ones, or all up to the newest one the person has seen. */
export const notificationsReadSchema = z.union([
  z.strictObject({ ids: z.array(idSchema).min(1).max(limits.itemsPerPage) }),
  z.strictObject({ until: z.iso.datetime() }),
]);
export type NotificationsRead = z.infer<typeof notificationsReadSchema>;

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
