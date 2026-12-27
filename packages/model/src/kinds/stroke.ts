import { z } from 'zod';
import { base64Schema } from '../base.ts';
import { inkColors, markerColors } from '../colors.ts';
import { boundsOfStroke, isStroke } from '../strokes.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  type KindDefinition,
} from './definition.ts';

/** Widths the interface offers. */
export const penWidths = [2, 4, 8] as const;
export const markerWidths = [16, 24] as const;

const widthSchema = z.number().min(1).max(100);
const inkSchema = z.enum(inkColors);
const markerSchema = z.enum(markerColors);

const schema = z.strictObject({
  ...baseShape,
  tool: z.enum(['pen', 'marker']),
  color: z.union([inkSchema, markerSchema]),
  width: widthSchema,
  /** Places of the pen as bytes, relative to the top left corner. */
  points: base64Schema.refine(isStroke),
});

export type StrokeProps = z.infer<typeof schema>;

/** Choices the pen and the marker remember, each its own. */
export const strokeToolSchema = z.strictObject({
  tool: schema.shape.tool,
  pen: z.strictObject({ color: inkSchema, width: widthSchema }),
  marker: z.strictObject({ color: markerSchema, width: widthSchema }),
});

/** A single dot. */
const dot = 'AAAAAAAAAACA';

export const stroke: KindDefinition<StrokeProps> = {
  schema,
  createSchema: completing(schema, baseDefaults),
  changeSchema: schema.omit({ tool: true, points: true }).exactPartial(),
  storedSchema: completing(schema.loose(), baseDefaults),
  added: baseDefaults,
  ...plainKind,
  fixedProps: ['tool', 'points'],
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: null, resizes: 'none', connectable: false, holds: [] },
  defaults: () => ({
    ...baseDefaults,
    tool: 'pen',
    color: 'ink',
    width: penWidths[0],
    points: dot,
  }),
  size: ({ points }) => boundsOfStroke(points),
};
