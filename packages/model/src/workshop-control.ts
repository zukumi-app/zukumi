import { z } from 'zod';
import { idSchema, type Id } from './base.ts';
import { boardViewSchema } from './http.ts';
import { limits } from './limits.ts';
import { reactionEmojiSchema } from './reaction.ts';
import { roundSettingsSchema } from './round.ts';
import { timeChangeSchema } from './time-changes.ts';
import {
  toolsSchema,
  briefSchema,
  durationSchema,
  agendaStepSchema,
  moderationModeSchema,
} from './workshop.ts';

const peopleSchema = z.array(idSchema).max(limits.namedPeople).refine(isUnique);

export const facilitatorsChangeSchema = z.strictObject({
  mode: moderationModeSchema,
  named: peopleSchema,
});

export type FacilitatorsChange = z.infer<typeof facilitatorsChangeSchema>;

/** Every value replaces the one before. */
export const workshopPatchSchema = z
  .strictObject({
    brief: briefSchema.min(1).nullable(),
    tools: toolsSchema,
    turns: z
      .strictObject({ people: peopleSchema.min(1), position: z.int().min(0) })
      .refine(({ people, position }) => position < people.length)
      .nullable(),
    /**
     * Whoever sets the frame presents it. While somebody else does, only by taking over, and then
     * everybody stays at the frame they are at.
     */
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
  /** The step to start instead of the one behind it, `null` to end the agenda. */
  to: idSchema.nullable().exactOptional(),
  /** Needed for a step that starts a round. */
  center: roundSettingsSchema.shape.center.optional(),
});

export type NextStep = z.infer<typeof nextStepSchema>;

export const moderatorChangeSchema = z.strictObject({ person: idSchema });

export type ModeratorChange = z.infer<typeof moderatorChangeSchema>;

export const workshopClientMessages = [
  /** Only for whoever has control. The server ignores it from everybody else. */
  z.object({ type: z.literal('summon'), view: boardViewSchema }),
  z.object({ type: z.literal('lower_hand'), connection: idSchema }),
  /** For everybody who sees the board. */
  z.object({ type: z.literal('hand'), isRaised: z.boolean() }),
  z.object({ type: z.literal('reaction'), emoji: reactionEmojiSchema }),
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
