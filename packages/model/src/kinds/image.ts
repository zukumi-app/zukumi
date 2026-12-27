import { z } from 'zod';
import { idSchema, lineSchema } from '../base.ts';
import { limits } from '../limits.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  lengthSchema,
  plainKind,
  turnableShape,
  type KindDefinition,
} from './definition.ts';

const shareSchema = z.number().min(0).max(1);
const pixelsSchema = z.int().min(1).max(limits.imageEdge);
/** Part that is shown, as shares of the whole image. */
const cropSchema = z
  .strictObject({
    x: shareSchema,
    y: shareSchema,
    width: shareSchema.positive(),
    height: shareSchema.positive(),
  })
  .refine(({ x, y, width, height }) => x + width <= 1.000_001 && y + height <= 1.000_001);

const schema = z.strictObject({
  ...baseShape,
  ...turnableShape,
  /** An image stored for this board. */
  media: idSchema,
  natural: z.strictObject({ width: pixelsSchema, height: pixelsSchema }),
  width: lengthSchema,
  height: lengthSchema,
  crop: cropSchema,
  /** For people who do not see it. Empty until somebody has written it. */
  alternative: lineSchema(limits.alternativeCharacters),
});
const added = { ...baseDefaults, rotation: 0 };

export type ImageProps = z.infer<typeof schema>;

/** Stands for an image nobody has chosen yet. */
const noMedia = '00000000-0000-4000-8000-000000000000';

export const image: KindDefinition<ImageProps> = {
  schema,
  createSchema: completing(schema, added),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.loose(), added),
  added,
  ...plainKind,
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: 'center', resizes: 'proportional', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    media: noMedia,
    natural: { width: 320, height: 240 },
    width: 320,
    height: 240,
    crop: { x: 0, y: 0, width: 1, height: 1 },
    alternative: '',
  }),
  size: ({ width, height }) => ({ width, height }),
};
