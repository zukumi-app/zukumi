import { z } from 'zod';
import { idSchema, pointSchema } from './base.ts';
import { coordinateSchema, lengthSchema } from './kinds/definition.ts';
import { noteToolSchema } from './kinds/note.ts';
import { limits } from './limits.ts';
import { noteOriginSchema } from './note-origin.ts';
import { richTextSchema } from './rich-text.ts';
import { timeBoxSchema } from './time-box.ts';

const positionSchema = z.strictObject({ x: coordinateSchema, y: coordinateSchema });

const rectSchema = z.strictObject({
  x: coordinateSchema,
  y: coordinateSchema,
  width: lengthSchema,
  height: lengthSchema,
});

/** Everybody reads what the reveal has brought. Nothing else appears before, and then Incognito ends. */
export const readingMs = 3_000;

export const roundSettingsSchema = z.strictObject({
  /**
   * The middle of what the person sees who starts it. The pointers of all others stand there, so that
   * nobody can tell who works where.
   */
  center: positionSchema,
  area: z.discriminatedUnion('type', [
    /** Only new notes are hidden. Everything that is open stays as it is. */
    z.strictObject({ type: z.literal('board') }),
    z.strictObject({ type: z.literal('frame'), frame: idSchema }),
    z.strictObject({ type: z.literal('view'), rect: rectSchema }),
  ]),
  durationMs: z.int().min(limits.shortestTimerMs).max(limits.longestTimerMs).nullable(),
  /** Fixed from the start. Anonymous rounds only ever show the count. */
  names: z.enum(['shown', 'withheld', 'anonymous']),
  others: z.enum(['sheets', 'count']),
  /** For anonymous rounds, the same for everyone. */
  look: noteToolSchema.nullable(),
});
export type RoundSettings = z.infer<typeof roundSettingsSchema>;

export const roundInfoSchema = z.object({
  ...roundSettingsSchema.omit({ center: true }).shape,
  ...timeBoxSchema.shape,
  id: idSchema,
  area: z.discriminatedUnion('type', [
    z.object({ type: z.literal('board') }),
    z.object({ type: z.literal('frame'), frame: idSchema, rect: rectSchema }),
    z.object({ type: z.literal('view'), rect: rectSchema }),
  ]),
  /** A few seconds after the start was asked for. */
  startsAt: z.iso.datetime(),
  /** Set by the reveal. */
  shownAt: z.iso.datetime().nullable(),
});
export type RoundInfo = z.infer<typeof roundInfoSchema>;

/**
 * Lasts from the start of a round until everybody has had time to read what the reveal has brought.
 * Until then nobody learns who points, selects or writes where, and the board shows no names.
 */
export const incognitoSchema = z.object({
  /** The last one. The mode goes on from one to the next. */
  round: idSchema,
  /** Where everybody sees the pointers of all others. */
  center: positionSchema,
  startsAt: z.iso.datetime(),
  /** `null` until it is known when the notes are shown. */
  endsAt: z.iso.datetime().nullable(),
  /** The last round that has begun, if new notes have no name because of it. */
  unnamedBy: idSchema.exactOptional(),
});
export type Incognito = z.infer<typeof incognitoSchema>;

/** One version of a note only its writer may read. A higher version replaces a lower one. */
export const hiddenNoteDraftSchema = z.strictObject({
  round: idSchema,
  id: idSchema,
  version: z.int().min(1).max(1_000_000_000),
  place: positionSchema,
  look: noteToolSchema.strict(),
  /** `null` deletes the note. */
  content: richTextSchema.nullable(),
});
export type HiddenNoteDraft = z.infer<typeof hiddenNoteDraftSchema>;

export const hiddenNoteSchema = hiddenNoteDraftSchema.extend({ frame: idSchema.nullable() });
export type HiddenNote = z.infer<typeof hiddenNoteSchema>;

export const hiddenResultSchema = z.object({
  id: idSchema,
  version: z.int().min(1),
  status: z.enum(['saved', 'outdated', 'round_over', 'forbidden', 'invalid', 'limit_reached']),
  /** Where the server has put the note, if not where the browser wanted it. */
  place: pointSchema.nullable(),
  /** The outdated version was saved once, so nothing of it is missing. */
  wasSaved: z.literal(true).exactOptional(),
});
export type HiddenResult = z.infer<typeof hiddenResultSchema>;

/** What the person still wants to add after the round, under a new id. */
export const lateNoteSchema = hiddenNoteDraftSchema
  .pick({ id: true, place: true, look: true })
  .extend({ content: richTextSchema });
export type LateNote = z.infer<typeof lateNoteSchema>;

export const roundClientMessages = [
  z.object({
    type: z.literal('hidden_note'),
    note: hiddenNoteDraftSchema,
    origin: noteOriginSchema.exactOptional(),
  }),
] as const;

export const roundServerMessages = [
  /** Numbers only, for everyone the same and not with every note. */
  z.object({
    type: z.literal('round_progress'),
    round: idSchema,
    notes: z.array(z.object({ frame: idSchema.nullable(), count: z.int().min(0) })),
    done: z.int().min(0),
    total: z.int().min(0),
  }),
  /** After the catch-up. Everything the person has saved in the running round. */
  z.object({
    type: z.literal('own_hidden_notes'),
    round: idSchema,
    notes: z.array(hiddenNoteSchema),
    isDone: z.boolean(),
  }),
  z.object({ type: z.literal('hidden_results'), results: z.array(hiddenResultSchema) }),
] as const;

/** What to warn about before a round starts. */
export const roundPreviewSchema = z.object({
  present: z.int().min(0),
  cannotWrite: z.int().min(0),
  frames: z.int().min(0),
});
export type RoundPreview = z.infer<typeof roundPreviewSchema>;
