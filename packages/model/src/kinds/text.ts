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
export const textFontSizes = [20, 26, 36, 56] as const;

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

/** The width with other letters. A text that grows with its content keeps its lines, others keep their width. */
export function widthWithLetters(before: TextProps, next: number): number {
  const { sizing, width } = before;
  return sizing === 'auto' ? Math.ceil((width * next) / before.fontSize) : width;
}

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
