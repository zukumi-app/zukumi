import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { inkColors } from '../colors.ts';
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

const { fontSize, maxWidthEm } = tokens.boardObjects.text;

/** Sizes the interface offers. */
export const textFontSizes = [16, 24, 40] as const;

const schema = z.strictObject({
  ...baseShape,
  ...turnableShape,
  /** Measured while writing for `auto`, chosen by the person for `fixed`. */
  width: lengthSchema,
  sizing: z.enum(['auto', 'fixed']),
  fontSize: fontSizeSchema,
  color: z.enum(inkColors),
});

const added = { ...baseDefaults, rotation: 0 };

export type TextProps = z.infer<typeof schema>;

/** Choices the text tool remembers. */
export const textToolSchema = schema.pick({ fontSize: true, color: true });

export const text: KindDefinition<TextProps> = {
  schema,
  createSchema: completing(schema, added),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.loose(), added),
  added,
  ...plainKind,
  abilities: { turnsAround: 'origin', resizes: 'width', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    width: fontSize * maxWidthEm,
    sizing: 'auto',
    fontSize,
    color: 'ink',
  }),
  size: ({ width }) => ({ width, height: 'content' }),
};
