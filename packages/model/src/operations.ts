import { z } from 'zod';
import {
  base64Schema,
  idSchema,
  seqSchema,
  type Base64,
  type Id,
  type Seq,
  isRecord,
  recordSchema,
} from './base.ts';
import {
  objectKinds,
  type CreatableKind,
  type ObjectKind,
  type PropsByKind,
} from './kinds/index.ts';
import { orderSchema, type BaseDefaults } from './kinds/definition.ts';
import { limits } from './limits.ts';
import { boardObjectSchema, type BoardObject } from './objects.ts';
import { richTextSchema, type RichText } from './rich-text.ts';

/** What a browser may leave out when creating an object. Then the defaults apply. */
type OptionalProp<K extends ObjectKind> =
  | keyof BaseDefaults
  | 'rotation'
  | 'fontSizeLimit'
  | (K extends 'note' ? 'assignee' | 'rank' | 'pad' : never)
  | (K extends 'shape' ? 'verticalAlign' | 'fontSize' | 'textColor' | 'assignee' : never)
  | (K extends 'text' ? 'readAs' | 'language' : never);

/** Properties a browser may write. */
export type WritableProps<K extends ObjectKind> = Omit<
  PropsByKind[K],
  'author' | 'imported' | 'isVeiled' | OptionalProp<K>
> &
  Partial<Pick<PropsByKind[K], OptionalProp<K> & keyof PropsByKind[K]>>;

export type CreateOperation<Kind extends CreatableKind = CreatableKind> = {
  [K in Kind]: {
    op: 'create';
    object: Id;
    kind: K;
    props: WritableProps<K>;
    /** From a file. Then the person is not the author. */
    origin?: 'import';
  };
}[Kind];

export type Operation =
  | CreateOperation
  | {
      op: 'set';
      object: Id;
      props: Record<string, unknown>;
      ifUnchangedSince?: Record<string, Seq>;
      /** Entries as the person saw them. What they left as it was does not replace other changes. */
      basis?: Record<string, unknown>;
    }
  | {
      op: 'delete';
      object: Id;
      ifUnchangedSince?: Seq;
      /** Nobody has asked for it: the object stays if it has text by then. */
      onlyIfBlank?: true;
      /** Takes a creation back: the object stays if somebody else has commented on it by then. */
      unlessDiscussed?: true;
    }
  | {
      op: 'restore';
      object: Id;
      /** Compared with the number of the deletion. */
      ifUnchangedSince?: Seq;
    }
  | { op: 'text'; object: Id; field: string; generation: Id; update: Base64 }
  | {
      op: 'convert';
      object: Id;
      kind: ObjectKind;
      /** Compared with the last change of the kind. */
      ifUnchangedSince?: Seq;
    };

/** Operations of one gesture. They are saved together or not at all. */
export interface Transaction {
  id: Id;
  operations: Operation[];
  /** If one of these objects is gone, nothing of the transaction applies. */
  onlyIf?: Id[];
  /** The round without names that was in force when it was made. It may arrive after the round. */
  unnamedBy?: Id;
}

const conditionsSchema = z.custom<Record<string, Seq>>(
  (value) =>
    isRecord(value) && Object.values(value).every((seq) => seqSchema.safeParse(seq).success),
);

const createSchema = z.strictObject({
  op: z.literal('create'),
  object: idSchema,
  kind: z.string(),
  props: recordSchema,
  origin: z.literal('import').exactOptional(),
});
const setSchema = z.strictObject({
  op: z.literal('set'),
  object: idSchema,
  props: recordSchema,
  ifUnchangedSince: conditionsSchema.exactOptional(),
});
const deleteSchema = z.strictObject({
  op: z.literal('delete'),
  object: idSchema,
  ifUnchangedSince: seqSchema.exactOptional(),
  onlyIfBlank: z.literal(true).exactOptional(),
  unlessDiscussed: z.literal(true).exactOptional(),
});
const restoreSchema = z.strictObject({
  op: z.literal('restore'),
  object: idSchema,
  ifUnchangedSince: seqSchema.exactOptional(),
});
const textSchema = z.strictObject({
  op: z.literal('text'),
  object: idSchema,
  field: z.string(),
  generation: idSchema,
  update: z.string(),
});
const convertSchema = z.strictObject({
  op: z.literal('convert'),
  object: idSchema,
  kind: z.string(),
  ifUnchangedSince: seqSchema.exactOptional(),
});
const operationSchema = z.discriminatedUnion('op', [
  createSchema,
  setSchema.extend({ basis: recordSchema.exactOptional() }),
  deleteSchema,
  restoreSchema,
  textSchema,
  convertSchema,
]);

/** Operations that undo and redo consist of. */
export const historyOperationSchema = z.discriminatedUnion('op', [
  setSchema,
  deleteSchema,
  restoreSchema,
  convertSchema.extend({ kind: z.enum(objectKinds) }),
]);
export type HistoryOperation = z.infer<typeof historyOperationSchema>;

/**
 * Checks the shape only. Kind, properties, text updates and the number of operations are checked when
 * the transaction is applied: there a mistake rejects this one transaction instead of ending the
 * connection.
 */
export const transactionSchema = z.strictObject({
  id: idSchema,
  operations: z.array(operationSchema),
  onlyIf: z.array(idSchema).max(limits.presenceObjects).exactOptional(),
  unnamedBy: idSchema.exactOptional(),
});
/** As it arrives, before anybody has looked at kinds and properties. */
export type SentTransaction = z.infer<typeof transactionSchema>;
export type SentOperation = SentTransaction['operations'][number];

/** Operation as it was applied, without conditions. */
export type EntryOperation =
  | { op: 'create'; object: BoardObject }
  | {
      op: 'set';
      object: Id;
      props: Record<string, unknown>;
      /** Number of the change of the object before this one. */
      previous: Seq;
    }
  | { op: 'delete'; object: Id }
  | {
      op: 'text';
      object: Id;
      field: string;
      generation: Id;
      update: Base64;
      content: RichText;
      /** Number of the change of the object before this one. */
      previous: Seq;
    }
  | {
      op: 'convert';
      object: Id;
      kind: ObjectKind;
      /** All properties of the new kind. */
      props: Record<string, unknown>;
      retained: Record<string, unknown>;
      /** Number of the change of the object before this one. */
      previous: Seq;
    }
  | {
      /** The whole object, because texts of removed entries have come back with them. */
      op: 'replace';
      object: BoardObject;
      /** Number of the change of the object before this one. */
      previous: Seq;
    }
  /** New layer key from the server, because there was no room left. The order stays the same. */
  | { op: 'arrange'; object: Id; order: string };

/** The object an entry has changed. */
export function objectIdOf(operation: EntryOperation): Id {
  return typeof operation.object === 'string' ? operation.object : operation.object.id;
}

/** What the server has saved of a transaction. Without operations if everything was overruled. */
export interface Entry {
  seq: Seq;
  transaction: Id;
  operations: EntryOperation[];
  /** Time of the server from which everybody may see the change, if that is later than saving it. */
  shownAt?: string;
}

const entryOperationSchema: z.ZodType<EntryOperation> = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), object: boardObjectSchema }),
  z.object({
    op: z.literal('set'),
    object: idSchema,
    props: recordSchema,
    previous: seqSchema,
  }),
  z.object({ op: z.literal('delete'), object: idSchema }),
  z.object({
    op: z.literal('text'),
    object: idSchema,
    field: z.string(),
    generation: idSchema,
    update: base64Schema,
    content: richTextSchema,
    previous: seqSchema,
  }),
  z.object({
    op: z.literal('convert'),
    object: idSchema,
    kind: z.enum(objectKinds),
    props: recordSchema,
    retained: recordSchema,
    previous: seqSchema,
  }),
  z.object({ op: z.literal('replace'), object: boardObjectSchema, previous: seqSchema }),
  z.object({ op: z.literal('arrange'), object: idSchema, order: orderSchema }),
]);

export const entrySchema: z.ZodType<Entry> = z.object({
  seq: seqSchema,
  transaction: idSchema,
  operations: z.array(entryOperationSchema),
  shownAt: z.iso.datetime().exactOptional(),
});

const overruledSchema = z.object({
  object: idSchema,
  props: z.array(z.string()).exactOptional(),
  field: z.string().exactOptional(),
  cause: z.enum(['changed', 'deleted', 'text_replaced']),
});
/** A part of a transaction that did not apply. If it names no part, the whole object is meant. */
export type Overruled = z.infer<typeof overruledSchema>;

const rejectReasonSchema = z.enum([
  'forbidden',
  'invalid',
  'limit_reached',
  'id_taken',
  'text_base_missing',
  'protected',
  'locked_by_round',
]);
export type RejectReason = z.infer<typeof rejectReasonSchema>;

const acceptedSchema = z.object({
  transaction: idSchema,
  status: z.literal('accepted'),
  seq: seqSchema,
  overruled: z.array(overruledSchema),
  /**
   * Number of the last change before this transaction, for every object it has changed. It tells the
   * browser whether someone else has worked on the object since its own last change.
   */
  previous: z.record(idSchema, seqSchema),
});
const rejectedSchema = z.object({
  transaction: idSchema,
  status: z.literal('rejected'),
  reason: rejectReasonSchema,
  object: idSchema.exactOptional(),
  field: z.string().exactOptional(),
});
export const transactionResultSchema = z.discriminatedUnion('status', [
  acceptedSchema,
  rejectedSchema,
]);
export type AcceptedResult = z.infer<typeof acceptedSchema>;
export type RejectedResult = z.infer<typeof rejectedSchema>;
export type TransactionResult = z.infer<typeof transactionResultSchema>;
