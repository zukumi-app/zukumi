import { idSchema, presenceSchema, presentPersonSchema } from '@zukumi/model';
import { personRefSchema, reactionEmojiSchema, summonsSchema } from '@zukumi/model/service';
import { z } from 'zod';

/**
 * What instances tell each other about a board. Nobody acts on the content of a hint: entries, rights
 * and names of boards are always read from the database. What is never stored is the exception:
 * presence, summons and requests.
 */
export const boardHintSchema = z.discriminatedUnion('type', [
  /** There are new entries. The time serves the measurement only. */
  z.object({ type: z.literal('entries'), seq: z.int(), savedAt: z.number() }),
  z.object({ type: z.literal('access') }),
  z.object({ type: z.literal('changed'), version: z.int() }),
  z.object({ type: z.literal('workshop'), version: z.int() }),
  z.object({ type: z.literal('talk'), version: z.int() }),
  summonsSchema.extend({ type: z.literal('summoned'), instance: idSchema }),
  z.object({ type: z.literal('moderation_requested'), by: personRefSchema }),
  z.object({
    type: z.literal('reaction'),
    instance: idSchema,
    connection: idSchema.nullable(),
    emoji: reactionEmojiSchema,
  }),
  z.object({ type: z.literal('lower_hand'), connection: idSchema }),
  /** Somebody has voted, for the other tabs of the same person. */
  z.object({ type: z.literal('own_votes'), person: idSchema }),
  z.object({ type: z.literal('reactions') }),
  z.object({ type: z.literal('reports') }),
  /** Somebody has hidden something or shown it again. */
  z.object({ type: z.literal('withheld') }),
  z.object({
    type: z.literal('presence'),
    instance: idSchema,
    joined: z.array(presentPersonSchema),
    changed: z.array(z.object({ connection: idSchema, presence: presenceSchema })),
    left: z.array(idSchema),
  }),
  /** Everyone connected to one instance. Repeated regularly, so that lost hints do no harm. */
  z.object({
    type: z.literal('people'),
    instance: idSchema,
    people: z.array(presentPersonSchema),
  }),
  /** Asks the other instances for their people. */
  z.object({ type: z.literal('who') }),
]);
export type BoardHint = z.infer<typeof boardHintSchema>;

export const sessionHintSchema = z.object({ account: idSchema });
export type SessionHint = z.infer<typeof sessionHintSchema>;
