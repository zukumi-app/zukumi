import { z } from 'zod';
import { stickerNames } from '../stickers.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  turnableShape,
  type KindDefinition,
} from './definition.ts';

/** Width and height. */
export const stickerSizes = { min: 16, max: 2_000 } as const;

const schema = z.strictObject({
  ...baseShape,
  ...turnableShape,
  emoji: z.enum(stickerNames),
  size: z.number().min(stickerSizes.min).max(stickerSizes.max),
});
const added = { ...baseDefaults, rotation: 0 };

export type StickerProps = z.infer<typeof schema>;

export const sticker: KindDefinition<StickerProps> = {
  schema,
  createSchema: completing(schema, added),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.loose(), added),
  added,
  ...plainKind,
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: 'center', resizes: 'proportional', connectable: true, holds: [] },
  defaults: () => ({ ...added, emoji: 'thumbs_up', size: 96 }),
  size: ({ size }) => ({ width: size, height: size }),
};
