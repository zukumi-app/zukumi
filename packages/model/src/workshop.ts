import { z } from 'zod';
import { idSchema, lineSchema } from './base.ts';
import { boardViewSchema, personRefSchema } from './http.ts';
import { creatableKinds } from './kinds/index.ts';
import { limits } from './limits.ts';
import { reactionEmojiSchema } from './reaction.ts';
import { incognitoSchema, roundInfoSchema, roundSettingsSchema } from './round.ts';
import { timeBoxSchema } from './time-box.ts';
import { voteInfoSchema, voteRulesSchema } from './vote.ts';

export const toolNameSchema = z.enum(['select', 'hand', ...creatableKinds]);

export type ToolName = z.infer<typeof toolNameSchema>;

/** `null`: all tools. */
export const toolsSchema = z
  .array(toolNameSchema)
  .min(1)
  .max(toolNameSchema.options.length)
  .nullable();

export const briefSchema = lineSchema(limits.briefCharacters);

export const durationSchema = z.int().min(limits.shortestTimerMs).max(limits.longestTimerMs);

export const agendaStepSchema = z.strictObject({
  id: idSchema,
  /** May be empty. */
  brief: briefSchema,
  /** Where the step takes place, `null` for the whole board. A vote is about the objects in it. */
  frame: idSchema.nullable(),
  /** Of the timer, the round or the vote. */
  durationMs: durationSchema.nullable(),
  tools: toolsSchema,
  activity: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('open') }),
    z.strictObject({ type: z.literal('show') }),
    z.strictObject({
      type: z.literal('hidden'),
      settings: roundSettingsSchema.omit({ durationMs: true, center: true }),
    }),
    z.strictObject({ type: z.literal('vote'), settings: voteRulesSchema }),
  ]),
});

export type AgendaStep = z.infer<typeof agendaStepSchema>;

/** Who may moderate: everybody who may edit except guests, or only people named here. */
export const moderationModeSchema = z.enum(['editors', 'named']);

export type ModerationMode = z.infer<typeof moderationModeSchema>;

/** The same for everyone on the board. Only moderators see what steps in a hidden frame are about. */
export const workshopStateSchema = z.object({
  /** Counts every change. */
  version: z.int().min(0),
  serverTime: z.iso.datetime(),
  moderator: z.object({ person: personRefSchema, isAway: z.boolean() }).nullable(),
  /** Tells every browser whether its own person may moderate. */
  facilitators: z.object({ mode: moderationModeSchema, named: z.array(idSchema) }),
  /** Whoever may comment may also edit for now. */
  isOpenForEditing: z.boolean(),
  brief: briefSchema.nullable(),
  tools: toolsSchema,
  timer: timeBoxSchema.extend({ durationMs: z.int().min(0) }).nullable(),
  /** In the order in which the steps take place. */
  agenda: z.object({ current: idSchema.nullable(), steps: z.array(agendaStepSchema) }),
  /** The running round, or the last one until its notes are shown. */
  round: roundInfoSchema.nullable(),
  /** Outlasts the round. */
  incognito: incognitoSchema.nullable(),
  /** The open vote, or the last closed one. */
  vote: voteInfoSchema.nullable(),
  /** The id stays the same until the end, whoever presents. */
  presentation: z.object({ id: idSchema, presenter: personRefSchema, frame: idSchema }).nullable(),
  turns: z.object({ people: z.array(personRefSchema), position: z.int().min(0) }).nullable(),
});

export type WorkshopState = z.infer<typeof workshopStateSchema>;

/** Somebody brings everybody to what they see. */
export const summonsSchema = z.object({ by: personRefSchema, view: boardViewSchema });

export type Summons = z.infer<typeof summonsSchema>;

export const workshopServerMessages = [
  /** After the catch-up and with every change. The same version can come again. */
  z.object({ type: z.literal('workshop'), state: workshopStateSchema }),
  summonsSchema.extend({ type: z.literal('summoned') }),
  /** Only to the moderator. */
  z.object({ type: z.literal('moderation_requested'), by: personRefSchema }),
  /** For a moment at the pointer. Without a person while a hidden round is running. */
  z.object({
    type: z.literal('reaction'),
    connection: idSchema.nullable(),
    emoji: reactionEmojiSchema,
  }),
] as const;
