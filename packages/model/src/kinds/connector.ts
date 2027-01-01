import { z } from 'zod';
import { entryFieldPattern, idSchema, isRecord, type Id } from '../base.ts';
import { anyInkSchema } from '../colors.ts';
import { fontSizeSchema, usualFontSize } from '../font-size.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  coordinateSchema,
  parentReference,
  plainKind,
  toCoordinate,
  withEntries,
  withStoredEntries,
  type KindDefinition,
  type ReferenceDefinition,
} from './definition.ts';
import { strokeStyleSchema, strokeWidthSchema } from './shape.ts';

export const connectorRoutes = ['straight', 'curved', 'elbow'] as const;
export const connectorTips = ['none', 'arrow', 'triangle', 'dot'] as const;
export const captionDirections = ['level', 'along', 'across'] as const;
/** As many as anybody can still tell apart on a long way. */
export const mostCaptions = 20;
/** More of them would lie on top of each other on most lines. */
export const mostLinePoints = 10;

const shareSchema = z.number().min(0).max(1);
const endSchema = z.strictObject({
  object: idSchema.nullable(),
  /** Place within the object as shares of width and height, `null` for the nearest side. */
  anchor: z.strictObject({ x: shareSchema, y: shareSchema }).nullable(),
  /** Where the connector ends without an object, or once the object is gone. */
  x: coordinateSchema,
  y: coordinateSchema,
});

const captionPlaceSchema = z.strictObject({
  /** Share of the way up to the point the text belongs to. */
  at: shareSchema,
  /**
   * Room between the line and the text, 0 on the line itself. Positive on the right of whoever
   * follows the way from its start.
   */
  offset: coordinateSchema,
  /** Where a text on the line itself was last. One across the line keeps its reading direction. */
  side: z.enum(['left', 'right']).exactOptional(),
  /** How this text looks by itself. Without them it follows the connector. */
  textDirection: z.enum(captionDirections).exactOptional(),
  fontSize: fontSizeSchema.exactOptional(),
  /**
   * Whether somebody has chosen a colour or style for all of this text. Its characters keep them, and
   * a choice for the whole connector leaves them out.
   */
  ownLook: z.literal(true).exactOptional(),
});
export type CaptionPlace = z.infer<typeof captionPlaceSchema>;

/** A point the way leads through. It moves along with both ends, more with the closer one. */
const linePointSchema = z.strictObject({
  /** Share of the straight way between both ends. */
  at: shareSchema,
  /** How far it is from there. */
  x: coordinateSchema,
  y: coordinateSchema,
});
export type LinePoint = z.infer<typeof linePointSchema>;

const schema = z.strictObject({
  ...baseShape,
  /** The ends alone decide about the place. */
  x: z.literal(0),
  y: z.literal(0),
  start: endSchema,
  end: endSchema,
  route: z.enum(connectorRoutes),
  /** How far the middle of the way is moved across its direction, 0 for the automatic way. */
  bend: coordinateSchema,
  /** In their order from the start. With any of them the bend does not count. */
  points: z.array(linePointSchema).max(mostLinePoints).readonly(),
  /** Whether a way with right angles runs around objects. Otherwise it takes the direct way. */
  avoidsObjects: z.boolean(),
  /** Whether it makes a small bow where it runs across a connector below it. */
  jumpsLines: z.boolean(),
  startTip: z.enum(connectorTips),
  endTip: z.enum(connectorTips),
  color: anyInkSchema,
  strokeWidth: strokeWidthSchema,
  strokeStyle: strokeStyleSchema,
  /** Where the text stands that every connector has. */
  textPlace: captionPlaceSchema,
  /** Whether all of its texts are level, follow the line or stand across it. */
  textDirection: z.enum(captionDirections),
  fontSize: fontSizeSchema,
});
const collections = { captions: { entry: captionPlaceSchema, most: mostCaptions } };

/** Older connectors do not have these yet. */
const added = {
  ...baseDefaults,
  bend: 0,
  points: [],
  avoidsObjects: true,
  jumpsLines: true,
  textPlace: { at: 0.5, offset: 0 },
  textDirection: 'level',
  fontSize: 16,
} as const satisfies Partial<z.infer<typeof schema>>;

export type ConnectorProps = z.infer<typeof schema> &
  Record<`captions/${string}`, CaptionPlace | null>;
const complete: z.ZodType<ConnectorProps> = withEntries(schema, collections);
const stored: z.ZodType<ConnectorProps> = withStoredEntries(schema, collections);
export type ConnectorEnd = ConnectorProps['start'];

/** Choices the connector tool remembers. */
export const connectorToolSchema = schema.pick({
  route: true,
  avoidsObjects: true,
  jumpsLines: true,
  startTip: true,
  endTip: true,
  color: true,
  strokeWidth: true,
  strokeStyle: true,
});

/** Every further text has a place and a field of its own: `caption/<id>`. */
export const connector: KindDefinition<ConnectorProps> = {
  schema: complete,
  createSchema: completing(complete, added),
  changeSchema: withEntries(schema.exactPartial(), collections),
  storedSchema: completing(stored, added),
  added,
  ...plainKind,
  collections,
  acceptsField: (props, field) => field === 'text' || placeOfCaption(props, field) !== null,
  references: [parentReference, endReference('start'), endReference('end')],
  abilities: { turnsAround: null, resizes: 'none', connectable: false, holds: [] },
  defaults: () => ({
    ...added,
    fontSize: usualFontSize,
    start: { object: null, anchor: null, x: 0, y: 0 },
    end: { object: null, anchor: null, x: 160, y: 0 },
    route: 'elbow',
    startTip: 'none',
    endTip: 'arrow',
    color: 'ink',
    strokeWidth: 2,
    strokeStyle: 'solid',
  }),
  size: ({ start, end }) => ({
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  }),
};

export function captionField(id: Id): string {
  return `caption/${id}`;
}

/** The property with the place of a text, null for fields no connector has. */
export function captionProperty(field: string): 'textPlace' | `captions/${string}` | null {
  if (field === 'text') return 'textPlace';
  const [area, id = ''] = field.split('/');
  return area === 'caption' && entryFieldPattern.test(field) ? `captions/${id}` : null;
}

/** Null if the connector does not have this text. */
export function placeOfCaption(props: ConnectorProps, field: string): CaptionPlace | null {
  const property = captionProperty(field);
  return property === null ? null : (props[property] ?? null);
}

/** What makes a connector lead the other way: its way stays, and its tips change places. */
export function reversed({
  startTip,
  endTip,
}: ConnectorProps): Pick<ConnectorProps, 'startTip' | 'endTip'> {
  return { startTip: endTip, endTip: startTip };
}

function endReference(property: 'start' | 'end'): ReferenceDefinition {
  return {
    property,
    acyclic: false,
    targetOf: objectOf,
    accepts: ({ abilities }) => abilities.connectable,
    redirected: (end, target) => (isRecord(end) ? { ...end, object: target } : end),
    detached: (_value, { x, y }): ConnectorEnd => ({
      object: null,
      anchor: null,
      x: toCoordinate(x),
      y: toCoordinate(y),
    }),
  };
}

function objectOf(end: unknown): Id | null {
  return isRecord(end) && typeof end['object'] === 'string' ? end['object'] : null;
}
