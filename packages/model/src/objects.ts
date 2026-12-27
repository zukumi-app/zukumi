import { z } from 'zod';
import { idSchema, recordSchema, seqSchema, type Id, type Seq } from './base.ts';
import { kindDefinition, objectKinds, type ObjectKind, type PropsByKind } from './kinds/index.ts';
import { textFieldSchema, type TextField } from './rich-text.ts';

/** One object of a given kind. */
export interface ObjectOf<K extends ObjectKind> {
  id: Id;
  kind: K;
  props: PropsByKind[K];
  texts: Record<string, TextField>;
  /** Properties of the kinds it has been before. Converting back uses them again. */
  retained?: Record<string, unknown>;
  /** 0 while the server has not confirmed the object yet. */
  createdSeq: Seq;
  /**
   * Last change per property, `text:<field>` or `kind`, only if later than the creation. Restoring
   * the object adds a number as `restored` and a new layer key from the server one as `arranged`.
   * Both serve catching up only and leave the other numbers alone.
   */
  changedSeqs: Record<string, Seq>;
}
export type BoardObject = { [K in ObjectKind]: ObjectOf<K> }[ObjectKind];

export interface BoardDocument {
  epoch: Id;
  seq: Seq;
  objects: BoardObject[];
}
export interface BoardState {
  epoch: Id;
  seq: Seq;
  objects: ReadonlyMap<Id, BoardObject>;
}

const objectSchemas = objectKinds.map((kind) =>
  z.looseObject({
    id: idSchema,
    kind: z.literal(kind),
    props: kindDefinition(kind).storedSchema,
    texts: z.record(z.string(), textFieldSchema),
    retained: recordSchema.exactOptional(),
    createdSeq: seqSchema,
    changedSeqs: z.record(z.string(), seqSchema),
  }),
);

/**
 * For reading: keeps what a newer version has written. The assertion restores the link between kind
 * and properties that gets lost when the schemas are built in a loop.
 */
export const boardObjectSchema = z.discriminatedUnion(
  'kind',
  objectSchemas as unknown as [z.ZodObject<{ kind: z.ZodLiteral<ObjectKind> }>],
) as unknown as z.ZodType<BoardObject>;

export const boardDocumentSchema: z.ZodType<BoardDocument> = z.object({
  epoch: idSchema,
  seq: seqSchema,
  objects: z.array(boardObjectSchema),
});

/** The properties by name, for code that treats all kinds alike. */
export function propsOf({ props }: Pick<BoardObject, 'props'>): Readonly<Record<string, unknown>> {
  // They are plain objects. The compiler only doubts it where their type is an interface.
  return props as object as Readonly<Record<string, unknown>>;
}

/** An object, or the change that has made it another kind. */
interface Stored {
  readonly kind: ObjectKind;
  readonly props: object;
  readonly retained?: Record<string, unknown>;
}

/**
 * Fills in properties that did not exist yet when the object was stored. A former kind may have had
 * them already, and then its values apply.
 */
export function completeObject<T extends Stored>(stored: T): T {
  const { added } = kindDefinition(stored.kind);
  const missing = Object.keys(added).filter((name) => !(name in stored.props));
  if (missing.length === 0) return stored;
  const { retained, ...object } = stored;
  const former = Object.entries(retained ?? {});
  const [known, others] = [true, false].map((isMissing) =>
    Object.fromEntries(former.filter(([name]) => missing.includes(name) === isMissing)),
  );
  const props = { ...added, ...known, ...stored.props };
  return { ...object, props, ...(retained && { retained: others }) } as unknown as T;
}

/** Size at the current scale. The height of free text follows from its content. */
export function objectSize<K extends ObjectKind>(
  object: Pick<ObjectOf<K>, 'kind' | 'props'>,
): { width: number; height: number | 'content' } {
  return kindDefinition(object.kind).size(object.props);
}

/** Order of the layers from bottom to top. The id decides between equal keys. */
export function compareLayer(a: BoardObject, b: BoardObject): number {
  if (a.props.order !== b.props.order) return a.props.order < b.props.order ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
