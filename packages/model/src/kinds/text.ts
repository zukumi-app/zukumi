import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { anyInkSchema } from '../colors.ts';
import { turnPoint } from '../geometry/transform.ts';
import { pluginNames } from '../plugins.ts';
import { fontSizeSchema } from '../font-size.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  lengthSchema,
  plainKind,
  toCoordinate,
  toLength,
  turnableShape,
  type KindDefinition,
} from './definition.ts';

const { fontSize, maxWidthEm } = tokens.boardObjects.text;

const languages = ['typescript', 'json', 'html', 'css', 'sql', 'python', 'shell'] as const;

const schema = z.strictObject({
  ...baseShape,
  ...turnableShape,
  /** Measured while writing for `auto`, chosen by the person for `fixed`. */
  width: lengthSchema,
  sizing: z.enum(['auto', 'fixed']),
  fontSize: fontSizeSchema,
  color: anyInkSchema,
  /** `plain` is a text field. A document shows its words as `text`, or as a plugin reads them. */
  readAs: z.enum(['plain', 'text', ...pluginNames]),
  /** Of a program. Its plugin finds out by itself unless somebody has chosen. */
  language: z.enum(['auto', ...languages]),
});

const added = {
  ...baseDefaults,
  rotation: 0,
  readAs: 'plain' as const,
  language: 'auto' as const,
};

export type TextProps = z.infer<typeof schema>;

/** Choices the text tool remembers. */
export const textToolSchema = schema.pick({ fontSize: true, color: true });

/** Room for a short heading in one line, in em. */
const leastSheet = 16;

/**
 * The width with other letters. A text that grows with its content keeps its lines, and the smallest
 * sheet stays the smallest. Others keep their width.
 */
export function widthWithLetters(before: TextProps, next: number): number {
  const { sizing, width, readAs, fontSize: em } = before;
  if (readAs !== 'plain' && width === toLength(leastSheet * em)) return toLength(leastSheet * next);
  return sizing === 'auto' ? Math.ceil((width * next) / em) : width;
}

/** Between the edge and the letters. A document stands on a sheet. */
export function textPadding({ readAs, fontSize: em }: TextProps): number {
  return readAs === 'plain' ? 0 : em;
}

const { code } = tokens.typography;
/** Of every letter in a program, in em. */
const letterWidth = Number.parseFloat(code.fontSize) * Number.parseFloat(code.letterWidth);
/** What a program shows for a tab. */
const shownTab = '    ';
/** Longer lines of a program break, because a sheet for them would be hard to take in. */
const mostLetters = 80;

/** Of a sheet with its edges, in em. The lines of a program stay whole. */
function leastWidth(readAs: TextProps['readAs'], written: string): number {
  if (readAs === 'plain') return 0;
  if (readAs !== 'code') return leastSheet;
  const longest = Math.max(
    ...written.split('\n').map((line) => line.replaceAll('\t', shownTab).length),
  );
  // The caret has room behind the last letter.
  return Math.max(leastSheet, (Math.min(longest, mostLetters) + 1) * letterWidth + 2);
}

/** Everything that changes with the way a text is read. Its letters stay where they are. */
export function changeReading(
  props: TextProps,
  readAs: TextProps['readAs'],
  written: string,
): Partial<TextProps> {
  if (readAs === props.readAs) return {};
  const gained = textPadding({ ...props, readAs }) - textPadding(props);
  const { x, y } = turnPoint({ x: props.x - gained, y: props.y - gained }, props, props.rotation);
  const least = leastWidth(readAs, written) * props.fontSize;
  const width = toLength(Math.max(least, props.width + 2 * gained));
  return { readAs, x: toCoordinate(x), y: toCoordinate(y), width, sizing: 'fixed' };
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
