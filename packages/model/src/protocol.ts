import { z } from 'zod';
import { idSchema, standSchema, type Id, type Stand } from './base.ts';
import { personColors } from './colors.ts';
import { roundClientMessages, roundServerMessages } from './round.ts';
import { boardViewSchema } from './http.ts';
import { shownPlaceSchema, toCoordinate } from './kinds/definition.ts';
import { limits } from './limits.ts';
import { boardObjectSchema, type BoardObject } from './objects.ts';
import {
  entrySchema,
  transactionResultSchema,
  transactionSchema,
  type Entry,
  type TransactionResult,
} from './operations.ts';
import { rightSchema } from './rights.ts';
import { talkServerMessages } from './talk.ts';
import { voteServerMessages } from './vote.ts';
import { workshopServerMessages } from './workshop.ts';
import { workshopClientMessages } from './workshop-control.ts';

export const PROTOCOL_VERSION = 6;

/** Presence goes to everyone on the board with every movement, so it has to stay small. */
const presentObjectsSchema = z.array(idSchema).max(limits.presenceObjects);

export const presenceSchema = z.object({
  /** `null`: hidden or outside the board. */
  pointer: shownPlaceSchema.nullable(),
  selection: presentObjectsSchema,
  writing: idSchema.nullable(),
  /** Offset of a drag that is still going on. */
  moving: z
    .object({
      objects: presentObjectsSchema,
      dx: z.number().transform(toCoordinate),
      dy: z.number().transform(toCoordinate),
    })
    .nullable(),
  /** What the person sees, for everybody who follows them. Missing if unknown. */
  view: boardViewSchema.exactOptional(),
  /** The person draws with the laser pointer where the pointer is. Missing while they do not. */
  laser: z.literal(true).exactOptional(),
  /** Since when the person has the hand up. Missing while it is down. Only the server sets it. */
  handRaisedAt: z.iso.datetime().exactOptional(),
});
export type Presence = z.infer<typeof presenceSchema>;

export const presentPersonSchema = z.object({
  connection: idSchema,
  account: idSchema,
  name: z.string(),
  color: z.enum(personColors),
  picture: idSchema.exactOptional(),
  label: z.literal('guest').nullable(),
  presence: presenceSchema,
});
export type PresentPerson = z.infer<typeof presentPersonSchema>;

/** The size of a message is limited before it is parsed. */
export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), protocol: z.int(), stand: standSchema }),
  z.object({
    type: z.literal('transactions'),
    transactions: z.array(transactionSchema).max(limits.transactionsPerMessage),
  }),
  z.object({
    type: z.literal('presence'),
    presence: presenceSchema.omit({ handRaisedAt: true }),
  }),
  ...workshopClientMessages,
  ...roundClientMessages,
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

/** Difference to the current stand. Changed objects are complete. */
export interface CatchUpMessage {
  type: 'catch_up';
  stand: Stand;
  objects: BoardObject[];
  deleted: Id[];
}
export interface EntriesMessage {
  type: 'entries';
  entries: Entry[];
}
export interface ResultsMessage {
  type: 'results';
  results: TransactionResult[];
}

const byeReasonSchema = z.enum([
  'signed_out',
  'no_access',
  'shutting_down',
  'too_many_messages',
  'too_many_connections',
  /** As many guests without an account are here as may be. */
  'board_full',
  'invalid_message',
  'protocol_unsupported',
]);
export type ByeReason = z.infer<typeof byeReasonSchema>;

export const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('welcome'),
    protocol: z.int(),
    connection: idSchema,
    right: rightSchema,
    serverTime: z.iso.datetime(),
    /** Contains the own connection, the browser leaves it out. */
    people: z.array(presentPersonSchema),
    /** Changes may say what the person saw. Older servers refuse that and do not send this. */
    knowsSeen: z.literal(true).exactOptional(),
  }),
  z.object({
    type: z.literal('catch_up'),
    stand: standSchema,
    objects: z.array(boardObjectSchema),
    deleted: z.array(idSchema),
  }),
  z.object({ type: z.literal('entries'), entries: z.array(entrySchema) }),
  z.object({ type: z.literal('results'), results: z.array(transactionResultSchema) }),
  /** The same message for everyone. Contains the own connection, the browser leaves it out. */
  z.object({
    type: z.literal('presence'),
    joined: z.array(presentPersonSchema),
    changed: z.array(z.object({ connection: idSchema, presence: presenceSchema })),
    left: z.array(idSchema),
  }),
  z.object({ type: z.literal('access'), right: rightSchema }),
  /** Reload the named area over HTTP. */
  z.object({
    type: z.literal('changed'),
    area: z.enum(['board', 'own_votes', 'reactions', 'reports', 'withheld']),
  }),
  ...workshopServerMessages,
  ...talkServerMessages,
  ...roundServerMessages,
  ...voteServerMessages,
  z.object({ type: z.literal('reload') }),
  z.object({ type: z.literal('alive') }),
  z.object({
    type: z.literal('bye'),
    reason: byeReasonSchema,
    retryAfterMs: z.int().min(0).nullable(),
  }),
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;
