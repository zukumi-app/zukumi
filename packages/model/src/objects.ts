import { z } from 'zod';
import { idSchema, recordSchema, seqSchema, type Id, type Seq } from './base.ts';
import { kindDefinition, type ObjectKind, type PropsByKind } from './kinds/index.ts';
import { pluginNames, type PluginName } from './plugins.ts';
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
/** The same for several kinds: an object of one of them. */
export type AnyObjectOf<Kind extends ObjectKind> = { [K in Kind]: ObjectOf<K> }[Kind];
export type BoardObject = AnyObjectOf<ObjectKind>;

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

function objectSchemaOf<K extends ObjectKind>(
  kind: K,
): z.ZodObject<
  {
    id: z.ZodType<Id>;
    kind: z.ZodLiteral<K>;
    props: z.ZodType<PropsByKind[K]>;
    texts: z.ZodRecord<z.ZodString, z.ZodType<TextField>>;
    retained: z.ZodExactOptional<z.ZodType<Record<string, unknown>>>;
    createdSeq: z.ZodType<Seq>;
    changedSeqs: z.ZodRecord<z.ZodString, z.ZodType<Seq>>;
  },
  z.core.$loose
> {
  return z.looseObject({
    id: idSchema,
    kind: z.literal(kind),
    props: kindDefinition(kind).storedSchema,
    texts: z.record(z.string(), textFieldSchema),
    retained: recordSchema.exactOptional(),
    createdSeq: seqSchema,
    changedSeqs: z.record(z.string(), seqSchema),
  });
}

/** For reading: keeps what a newer version has written. */
export const boardObjectSchema: z.ZodType<BoardObject> = z.discriminatedUnion('kind', [
  objectSchemaOf('note'),
  objectSchemaOf('text'),
  objectSchemaOf('shape'),
  objectSchemaOf('connector'),
  objectSchemaOf('frame'),
  objectSchemaOf('stroke'),
  objectSchemaOf('image'),
  objectSchemaOf('table'),
  objectSchemaOf('card'),
  objectSchemaOf('kanban'),
  objectSchemaOf('mindmap_node'),
  objectSchemaOf('sticker'),
  objectSchemaOf('link_card'),
  objectSchemaOf('lanes'),
  objectSchemaOf('stack'),
  objectSchemaOf('person_figure'),
  objectSchemaOf('pad'),
  objectSchemaOf('hidden_sheet'),
]);

export const boardDocumentSchema: z.ZodType<BoardDocument> = z.object({
  epoch: idSchema,
  seq: seqSchema,
  objects: z.array(boardObjectSchema),
});

/** The properties by name, for code that treats all kinds alike. */
export function propsOf({ props }: Pick<BoardObject, 'props'>): Readonly<Record<string, unknown>> {
  return props;
}

/** An entry of a collection that has never been there is as good as removed. */
export function valueOf(object: BoardObject, name: string): unknown {
  return propsOf(object)[name] ?? null;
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
  const former = Object.entries(stored.retained ?? {});
  const known = former.filter(([name]) => missing.includes(name));
  const others = former.filter(([name]) => !missing.includes(name));
  return {
    ...stored,
    props: { ...added, ...Object.fromEntries(known), ...stored.props },
    ...(stored.retained !== undefined && { retained: Object.fromEntries(others) }),
  };
}

/** Size at the current scale. The height of free text follows from its content. */
export function objectSize<K extends ObjectKind>(
  object: Pick<ObjectOf<K>, 'kind' | 'props'> & Partial<Pick<ObjectOf<K>, 'texts'>>,
): { width: number; height: number | 'content' } {
  return kindDefinition(object.kind).size(object.props, object.texts);
}

/** What an object of the kind can have. Of several kinds, only what they share. */
export type ChangesOf<Whole extends BoardObject> = Partial<
  Pick<Whole['props'], keyof Whole['props']>
>;

/**
 * The same with properties whose names are only known when it runs, as they were sent, saved or put
 * together. Their types are not checked, because what a newer version has written has to stay. The
 * server checks before what a browser sends.
 */
export function withSentProps<Whole extends { readonly props: object }>(
  object: Whole,
  props: object,
): Whole {
  return { ...object, props: { ...object.props, ...props } };
}

/** The same object with some other properties. A list of unknown ones is refused. */
export function changedObject<Whole extends BoardObject, Props extends ChangesOf<Whole>>(
  object: Whole,
  props: string extends keyof Props ? never : Props,
): Whole {
  return { ...object, props: { ...object.props, ...props } };
}

/** A text whose signs have a meaning. */
export function isReadText(
  object: BoardObject,
): object is ObjectOf<'text'> & { readonly props: { readonly readAs: PluginName } } {
  return object.kind === 'text' && pluginNames.some((name) => name === object.props.readAs);
}

/** Order in which frames are listed and presented. The id decides between equal positions. */
export function compareFrames(a: ObjectOf<'frame'>, b: ObjectOf<'frame'>): number {
  // Positions differ in length, so position and id must not be compared as one text.
  if (a.props.position !== b.props.position) return a.props.position < b.props.position ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** Order of the layers from bottom to top. The id decides between equal keys. */
export function compareLayer(a: BoardObject, b: BoardObject): number {
  if (a.props.order !== b.props.order) return a.props.order < b.props.order ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
