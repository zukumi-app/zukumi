import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { idSchema } from '../base.ts';
import { anyInkSchema, anyPaperSchema } from '../colors.ts';
import { shapeVariants } from '../geometry/shape-paths.ts';
import { assigneeEntries, type AssignedProps } from './assignees.ts';
import { fontSizeSchema, usualFontSize } from '../font-size.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  lengthSchema,
  plainKind,
  turnableShape,
  withEntries,
  withStoredEntries,
  type KindDefinition,
} from './definition.ts';
import { alignSchema, verticalAlignSchema } from './text-look.ts';

/** Of a new shape, whatever its outline. */
export const shapeSize = tokens.boardObjects.shape;

/** Widths the interface offers. */
export const shapeStrokeWidths = [1, 2, 4] as const;
export const strokeWidthSchema = z.number().min(1).max(20);
/** From the usual one to the rarest, as the interface offers them. */
export const strokeStyles = [
  'solid',
  'dashed',
  'dotted',
  'dash_dotted',
  'zigzag',
  'double',
] as const;
export const strokeStyleSchema = z.enum(strokeStyles);

const schema = z.strictObject({
  ...baseShape,
  ...turnableShape,
  variant: z.enum(shapeVariants),
  width: lengthSchema,
  height: lengthSchema,
  fill: z.union([anyPaperSchema, z.literal('none')]),
  stroke: z.union([anyInkSchema, z.literal('none')]),
  strokeWidth: strokeWidthSchema,
  strokeStyle: strokeStyleSchema,
  opacity: z.number().min(0).max(1),
  align: alignSchema,
  verticalAlign: verticalAlignSchema,
  fontSize: fontSizeSchema,
  /** On paper and on the board the same name stands for different tones. */
  textColor: anyInkSchema,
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

export type ShapeProps = z.infer<typeof schema> & AssignedProps;

const complete: z.ZodType<ShapeProps> = withEntries(schema, assigneeEntries);
const stored: z.ZodType<ShapeProps> = withStoredEntries(schema, assigneeEntries);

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
  schema: complete,
  createSchema: completing(complete, added),
  changeSchema: withEntries(schema.exactPartial(), assigneeEntries),
  storedSchema: completing(stored, added),
  added,
  ...plainKind,
  collections: assigneeEntries,
  abilities: { turnsAround: 'center', resizes: 'free', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    fontSize: usualFontSize,
    variant: 'rectangle',
    ...shapeSize,
    fill: 'white',
    stroke: 'ink',
    strokeWidth: 2,
    strokeStyle: 'solid',
    opacity: 1,
    align: 'center',
  }),
  size: ({ width, height }) => ({ width, height }),
};
