import { z } from 'zod';
import { idSchema, lineSchema, type Id } from './base.ts';
import { boardViewSchema, personRefSchema } from './http.ts';
import { creatableKinds } from './kinds/index.ts';
import { limits } from './limits.ts';
import { reactionEmojiSchema } from './reaction.ts';
import { incognitoSchema, roundInfoSchema, roundSettingsSchema } from './round.ts';
import { timeBoxSchema, timeChangeSchema } from './time-box.ts';
import { voteInfoSchema, voteRulesSchema } from './vote.ts';

export const toolNameSchema = z.enum(['select', 'hand', ...creatableKinds]);
export type ToolName = z.infer<typeof toolNameSchema>;

/** `null`: all tools. */
const toolsSchema = z.array(toolNameSchema).min(1).max(toolNameSchema.options.length).nullable();
const briefSchema = lineSchema(limits.briefCharacters);
const durationSchema = z.int().min(limits.shortestTimerMs).max(limits.longestTimerMs);
const peopleSchema = z.array(idSchema).max(limits.namedPeople).refine(isUnique);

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
const moderationModeSchema = z.enum(['editors', 'named']);
export type ModerationMode = z.infer<typeof moderationModeSchema>;

export const facilitatorsChangeSchema = z.strictObject({
  mode: moderationModeSchema,
  named: peopleSchema,
});
export type FacilitatorsChange = z.infer<typeof facilitatorsChangeSchema>;

/** The same for everyone on the board. */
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
  presentation: z.object({ presenter: personRefSchema, frame: idSchema }).nullable(),
  turns: z.object({ people: z.array(personRefSchema), position: z.int().min(0) }).nullable(),
});
export type WorkshopState = z.infer<typeof workshopStateSchema>;

/** Every value replaces the one before. */
export const workshopPatchSchema = z
  .strictObject({
    brief: briefSchema.min(1).nullable(),
    tools: toolsSchema,
    turns: z
      .strictObject({ people: peopleSchema.min(1), position: z.int().min(0) })
      .refine(({ people, position }) => position < people.length)
      .nullable(),
    /** Whoever sets the frame presents it. While somebody else does, only by taking over. */
    presentation: z
      .strictObject({ frame: idSchema, takesOver: z.literal(true).exactOptional() })
      .nullable(),
    isOpenForEditing: z.boolean(),
  })
  .exactPartial()
  .refine((patch) => Object.keys(patch).length > 0);
export type WorkshopPatch = z.infer<typeof workshopPatchSchema>;

export const timerStartSchema = z.strictObject({ durationMs: durationSchema });
export type TimerStart = z.infer<typeof timerStartSchema>;

export const timeChangeRequestSchema = z.strictObject({ change: timeChangeSchema });
export type TimeChangeRequest = z.infer<typeof timeChangeRequestSchema>;

export const agendaSchema = z.strictObject({
  steps: z
    .array(agendaStepSchema)
    .max(limits.agendaSteps)
    .refine((steps) => isUnique(steps.map(({ id }) => id))),
});
export type Agenda = z.infer<typeof agendaSchema>;

/** Names the step the person sees, so that two clicks at once never skip one. */
export const nextStepSchema = z.strictObject({
  from: idSchema.nullable(),
  /** Needed for a step that starts a round. */
  center: roundSettingsSchema.shape.center.optional(),
});
export type NextStep = z.infer<typeof nextStepSchema>;

export const moderatorChangeSchema = z.strictObject({ person: idSchema });
export type ModeratorChange = z.infer<typeof moderatorChangeSchema>;

/** Somebody brings everybody to what they see. */
export const summonsSchema = z.object({ by: personRefSchema, view: boardViewSchema });
export type Summons = z.infer<typeof summonsSchema>;

export const workshopClientMessages = [
  /** Only for whoever has control. The server ignores it from everybody else. */
  z.object({ type: z.literal('summon'), view: boardViewSchema }),
  z.object({ type: z.literal('lower_hand'), connection: idSchema }),
  /** For everybody who sees the board. */
  z.object({ type: z.literal('hand'), isRaised: z.boolean() }),
  z.object({ type: z.literal('reaction'), emoji: reactionEmojiSchema }),
] as const;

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

export const presenterNoteSchema = z.strictObject({
  text: z
    .string()
    .max(limits.presenterNoteCharacters)
    .regex(/^[^\0\p{Cs}]*$/u),
});
export type PresenterNote = z.infer<typeof presenterNoteSchema>;

function isUnique(ids: readonly Id[]): boolean {
  return new Set(ids).size === ids.length;
}
