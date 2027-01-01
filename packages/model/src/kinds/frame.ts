import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { anyInkSchema, anyPaperSchema } from '../colors.ts';
import { orderBetween } from '../order.ts';
import { densitySchema, silentDensity, storedDensity } from './density.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  lengthSchema,
  orderSchema,
  plainKind,
  type KindDefinition,
} from './definition.ts';

export const frameCorners = ['square', 'slight', 'round', 'rounder'] as const;
export const frameEdges = [
  'smooth',
  'dashed',
  'dash_dotted',
  'zigzag',
  'double',
  'wavy',
  'torn',
  'none',
] as const;
export const frameSides = ['top', 'right', 'bottom', 'left'] as const;
export type FrameCorners = (typeof frameCorners)[number];
export type FrameEdge = (typeof frameEdges)[number];
export type FrameSide = (typeof frameSides)[number];

const lookShape = {
  corners: z.enum(frameCorners),
  /** Which of the corners look like this. Both at one side, and the others are square then. */
  cornersAt: z.enum(['all', ...frameSides]),
  /** The usual one is quieter than all colours. */
  lineColor: z.union([z.literal('usual'), anyInkSchema]),
  // One for each side, so that two people can change different ones.
  edgeTop: z.enum(frameEdges),
  edgeRight: z.enum(frameEdges),
  edgeBottom: z.enum(frameEdges),
  edgeLeft: z.enum(frameEdges),
};
/** How frames have looked before anybody could choose. */
const usualLook = {
  corners: 'slight',
  cornersAt: 'all',
  lineColor: 'usual',
  edgeTop: 'smooth',
  edgeRight: 'smooth',
  edgeBottom: 'smooth',
  edgeLeft: 'smooth',
} as const;

const schema = z.strictObject({
  ...baseShape,
  width: lengthSchema,
  height: lengthSchema,
  density: densitySchema,
  fill: z.union([anyPaperSchema, z.literal('none')]),
  ...lookShape,
  /** Rank in the list of frames, a key like that of the layers. */
  position: orderSchema,
  /** The contents are hidden from everybody who may not see them. */
  isVeiled: z.boolean(),
});
const changeable = schema.omit({ isVeiled: true });
const unveiled = { isVeiled: false };
const added = { ...baseDefaults, ...silentDensity, ...unveiled, ...usualLook };

export type FrameProps = z.infer<typeof schema>;

/** Choices the frame tool remembers. */
export const frameToolSchema = schema.pick({ fill: true });

/** Its text is the title. */
export const frame: KindDefinition<FrameProps> = {
  schema,
  // Whoever creates a frame has nothing in it to hide yet.
  createSchema: completing(schema, added).transform((props) => ({ ...props, ...unveiled })),
  changeSchema: changeable.exactPartial(),
  storedSchema: completing(schema.extend(storedDensity).loose(), added),
  added,
  ...plainKind,
  serverProps: ['isVeiled'],
  abilities: { turnsAround: null, resizes: 'free', connectable: true, holds: 'any' },
  defaults: () => ({
    ...added,
    density: 'regular',
    ...tokens.boardObjects.frame,
    fill: 'none',
    position: orderBetween(null, null),
  }),
  size: ({ width, height }) => ({ width, height }),
};
