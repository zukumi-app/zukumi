import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { paperColors } from '../colors.ts';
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

const schema = z.strictObject({
  ...baseShape,
  width: lengthSchema,
  height: lengthSchema,
  density: densitySchema,
  fill: z.enum([...paperColors, 'none']),
  /** Rank in the list of frames, a key like that of the layers. */
  position: orderSchema,
  /** The contents are hidden from everybody who may not see them. */
  isVeiled: z.boolean(),
});
const changeable = schema.omit({ isVeiled: true });
const unveiled = { isVeiled: false };
const added = { ...baseDefaults, ...silentDensity, ...unveiled };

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
