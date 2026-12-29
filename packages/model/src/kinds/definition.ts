import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { idPattern, idSchema, isRecord, type Id, type Point } from '../base.ts';
import { limits } from '../limits.ts';
import { orderPattern } from '../order.ts';

/** Keeps positions precise enough for the graphics card. */
const farthestCoordinate = 10_000_000;

export const coordinateSchema = z.number().min(-farthestCoordinate).max(farthestCoordinate);

/** Fine enough for every zoom, short in the document and never out of range. */
export function toCoordinate(value: number): number {
  const rounded = Math.round(value * 1_000) / 1_000;
  return Math.min(farthestCoordinate, Math.max(-farthestCoordinate, rounded));
}

/**
 * Where somebody looks or points. Beyond the edge of the board it becomes the edge, because nobody
 * has to be refused for that.
 */
export const shownPlaceSchema = z.object({
  x: z.number().transform(toCoordinate),
  y: z.number().transform(toCoordinate),
});

export const orderSchema = z.string().regex(orderPattern);
export const lengths = { min: 1, max: 100_000 } as const;
export const lengthSchema = z.number().min(lengths.min).max(lengths.max);

/** The closest length an object may have. */
export function toLength(value: number): number {
  return Math.min(lengths.max, Math.max(lengths.min, value));
}

export const fontSizeSchema = z.number().min(8).max(400);
/** Text of new objects, about 16 pixels high at 100 %. */
export const usualFontSize = tokens.boardObjects.text.fontSize;

/** Every kind has these properties. */
export const baseShape = {
  /** Top left corner on the board, also of an object within a frame. */
  x: coordinateSchema,
  y: coordinateSchema,
  /** Layer. */
  order: orderSchema,
  /** What holds the object, for example a frame. */
  parent: idSchema.nullable(),
  /** Nested groups, the outermost first. */
  groups: z
    .array(idSchema)
    .max(limits.groupLevels)
    .refine((groups) => new Set(groups).size === groups.length),
  /** Protects against mistakes. Only the interface heeds it. */
  locked: z.boolean(),
  /** Only people with full access may change the object. The server sees to it. */
  protected: z.boolean(),
};

/** Degrees, clockwise. Only for kinds that can turn. */
export const turnableShape = { rotation: z.number().min(0).lt(360) };

export interface BaseProps {
  x: number;
  y: number;
  order: string;
  parent: Id | null;
  groups: Id[];
  locked: boolean;
  protected: boolean;
}

export type BaseDefaults = Pick<BaseProps, 'parent' | 'groups' | 'locked' | 'protected'>;
export const baseDefaults: BaseDefaults = {
  parent: null,
  groups: [],
  locked: false,
  protected: false,
};

export interface KindAbilities {
  /** `origin` for free text, because only a browser knows its height. */
  readonly turnsAround: 'center' | 'origin' | null;
  readonly resizes: 'free' | 'proportional' | 'width' | 'none';
  /** Whether connectors can end at it. */
  readonly connectable: boolean;
  /** Kinds it can hold. */
  readonly holds: 'any' | readonly string[];
}

/** A property that names another object. */
export interface ReferenceDefinition {
  readonly property: 'parent' | 'branch' | 'start' | 'end';
  /** Whether following the reference must never lead back to the object. */
  readonly acyclic: boolean;
  targetOf: (value: unknown) => Id | null;
  /** Whether an object of the kind may refer to the target. */
  accepts: (
    target: { readonly kind: string; readonly abilities: KindAbilities },
    kind: string,
  ) => boolean;
  /** The same reference to another object. */
  redirected: (value: unknown, target: Id) => unknown;
  /** Value once the target is gone. The point is the last known place of contact. */
  detached: (value: unknown, at: Point) => unknown;
}

export const parentReference: ReferenceDefinition = {
  property: 'parent',
  acyclic: true,
  targetOf: (value) => (typeof value === 'string' ? value : null),
  accepts: ({ abilities: { holds } }, kind) => holds === 'any' || holds.includes(kind),
  redirected: (_value, target) => target,
  detached: () => null,
};

/**
 * Entries that are changed one by one, each as a property of its own: `<collection>/<id>`. So two
 * people can add one at the same time. `null` stands for a removed entry.
 */
export interface CollectionDefinition {
  readonly entry: z.ZodType;
  /** Entries at most, not counting removed ones. */
  readonly most: number;
}

export interface KindDefinition<P extends BaseProps> {
  /** Strict: unknown properties are an error. */
  readonly schema: z.ZodType<P>;
  /** What a browser may send when creating the object. */
  readonly createSchema: z.ZodType<object>;
  /** What a browser may send when changing the object. */
  readonly changeSchema: z.ZodType<object>;
  /** For reading: keeps properties a newer version has written. */
  readonly storedSchema: z.ZodType<P>;
  /** Properties that older objects and new ones may lack, with the values that apply then. */
  readonly added: Partial<P>;
  readonly serverProps: readonly (keyof P)[];
  /** Only set when creating the object. */
  readonly fixedProps: readonly (keyof P)[];
  readonly collections: Readonly<Record<string, CollectionDefinition>>;
  /** Always there. The main text is called `text`. */
  readonly textFields: readonly string[];
  /** Also answers for fields that come into being with the first character. */
  acceptsField: (props: P, field: string) => boolean;
  readonly references: readonly ReferenceDefinition[];
  readonly abilities: KindAbilities;
  /** Everything but place and layer. */
  defaults: () => Omit<P, 'x' | 'y' | 'order'>;
  /** For connectors only the distance between the ends as saved. */
  size: (props: P) => { width: number; height: number | 'content' };
}

/** What most kinds have in common: one text, everything changeable. */
export const plainKind = {
  serverProps: [],
  fixedProps: [],
  collections: {},
  textFields: ['text'],
  acceptsField: (_props: unknown, field: string) => field === 'text',
  references: [parentReference],
} as const;

type Collections = Readonly<Record<string, CollectionDefinition>>;
/** Every entry of the collections, each a property of its own. */
type Entries<Known extends Collections> = {
  [Name in keyof Known & string as `${Name}/${string}`]: z.infer<Known[Name]['entry']> | null;
};
type WithEntries<Shape extends z.ZodRawShape, Known extends Collections> = z.ZodType<
  z.infer<z.ZodObject<Shape, z.core.$loose>> & Entries<Known>,
  object
>;

/** Lets entries of collections pass, and nothing else a strict schema does not know. */
export function withEntries<Shape extends z.ZodRawShape, Known extends Collections>(
  schema: z.ZodObject<Shape, z.core.$strict>,
  collections: Known,
): WithEntries<Shape, Known> {
  // Names are checked first, because reading the object drops some of them without a word.
  const known = z.custom<object>(
    (props) =>
      isRecord(props) &&
      Object.keys(props).every(
        (name) =>
          Object.hasOwn(schema.shape, name) || entrySchemaOf(collections, name) !== undefined,
      ),
  );
  return known.pipe(withStoredEntries(schema, collections));
}

/** For reading: entries must fit, properties of a newer version are kept. */
export function withStoredEntries<Shape extends z.ZodRawShape, Known extends Collections>(
  schema: z.ZodObject<Shape, z.core.$strict>,
  collections: Known,
): WithEntries<Shape, Known> {
  return schema
    .loose()
    .refine((props): props is typeof props & Entries<Known> =>
      hasFittingEntries(props, collections),
    );
}

function hasFittingEntries<Known extends Collections>(
  props: object,
  collections: Known,
): props is Entries<Known> {
  return Object.entries(props).every(([name, value]) => {
    const entry = entrySchemaOf(collections, name);
    return entry === undefined || value === null || entry.safeParse(value).success;
  });
}

function entrySchemaOf(collections: Collections, name: string): z.ZodType | undefined {
  const [collection = '', id, ...rest] = name.split('/');
  if (!Object.hasOwn(collections, collection)) return undefined;
  if (rest.length > 0 || !idSchema.safeParse(id).success) return undefined;
  return collections[collection]?.entry;
}

/** Entries with a place among the others. */
export const rankedShape = { rank: orderSchema };
export interface Ranked {
  rank: string;
}

type EntryName<Collection extends string> = `${Collection}/${string}`;

/**
 * The entries of a collection in their order, without removed ones. The id decides between equals.
 * A name without a valid id is none, and nothing has checked its value.
 */
export function entriesOf<Collection extends string, Value extends Ranked>(
  props: Readonly<Record<EntryName<Collection>, Value | null>>,
  collection: Collection,
): { id: Id; value: Value }[] {
  const prefix = `${collection}/`;
  return Object.keys(props)
    .filter((name): name is EntryName<Collection> => isEntryOf(prefix, name))
    .flatMap((name) => {
      const value = props[name];
      return value === null ? [] : [{ id: name.slice(prefix.length), value }];
    })
    .sort((a, b) => {
      const byRank = compareText(a.value.rank, b.value.rank);
      return byRank === 0 ? compareText(a.id, b.id) : byRank;
    });
}

function isEntryOf(prefix: string, name: string): boolean {
  return name.startsWith(prefix) && idPattern.test(name.slice(prefix.length));
}

export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Accepts what was written before some properties existed. */
export function completing<T>(schema: z.ZodType<T>, added: object): z.ZodType<T> {
  return z.preprocess((props) => (isRecord(props) ? { ...added, ...props } : props), schema);
}
