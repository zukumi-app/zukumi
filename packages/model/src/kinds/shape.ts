import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { idSchema } from '../base.ts';
import { inkColors, paperColors } from '../colors.ts';
import { shapeVariants, type ShapeVariant } from '../geometry/shape-paths.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  fontSizeSchema,
  lengthSchema,
  plainKind,
  turnableShape,
  type KindDefinition,
} from './definition.ts';

const { shape: common, diamond } = tokens.boardObjects;

/** Widths the interface offers. */
export const shapeStrokeWidths = [1, 2, 4] as const;
export const strokeWidthSchema = z.number().min(1).max(20);
export const strokeStyleSchema = z.enum(['solid', 'dashed', 'dotted']);

const schema = z.strictObject({
  ...baseShape,
  ...turnableShape,
  variant: z.enum(shapeVariants),
  width: lengthSchema,
  height: lengthSchema,
  fill: z.enum([...paperColors, 'none']),
  stroke: z.enum([...inkColors, 'none']),
  strokeWidth: strokeWidthSchema,
  strokeStyle: strokeStyleSchema,
  opacity: z.number().min(0).max(1),
  align: z.enum(['start', 'center', 'end']),
  verticalAlign: z.enum(['top', 'middle', 'bottom']),
  fontSize: fontSizeSchema,
  /** On paper and on the board the same name stands for different tones. */
  textColor: z.enum(inkColors),
  /** Who takes care of it. */
  assignee: idSchema.nullable(),
});

const added = {
  ...baseDefaults,
  rotation: 0,
  verticalAlign: 'middle',
  fontSize: 18,
  textColor: 'ink',
  assignee: null,
} as const;

export type ShapeProps = z.infer<typeof schema>;

/** Choices the shape tool remembers. */
export const shapeToolSchema = schema.pick({
  variant: true,
  fill: true,
  stroke: true,
  strokeWidth: true,
  strokeStyle: true,
  opacity: true,
  align: true,
  verticalAlign: true,
  fontSize: true,
  textColor: true,
});

export const shape: KindDefinition<ShapeProps> = {
  schema,
  createSchema: completing(schema, added),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.loose(), added),
  added,
  ...plainKind,
  abilities: { turnsAround: 'center', resizes: 'free', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    variant: 'rectangle',
    ...shapeStartSize('rectangle'),
    fill: 'white',
    stroke: 'ink',
    strokeWidth: 2,
    strokeStyle: 'solid',
    opacity: 1,
    align: 'center',
  }),
  size: ({ width, height }) => ({ width, height }),
};

export function shapeStartSize(variant: ShapeVariant): Pick<ShapeProps, 'width' | 'height'> {
  return variant === 'diamond' ? { ...diamond } : { ...common };
}
