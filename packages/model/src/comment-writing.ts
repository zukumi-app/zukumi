import { z } from 'zod';
import { idSchema, type Id } from './base.ts';
import { personRefSchema } from './http.ts';
import { limits } from './limits.ts';
import { notificationKinds } from './notification-kinds.ts';
import {
  type CommentBody,
  commentBodySchema,
  threadAnchorSchema,
  threadSchema,
  peopleSchema,
  unreadSchema,
} from './talk.ts';

export function mentionedIn(body: CommentBody): Id[] {
  const people = body.flatMap((part) => (part.type === 'mention' ? [part.person] : []));
  return [...new Set(people)];
}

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

export const commentPatchSchema = z.strictObject({
  body: commentBodySchema,
  /** What the comment said when the person began to change it. */
  from: commentBodySchema.exactOptional(),
});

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
