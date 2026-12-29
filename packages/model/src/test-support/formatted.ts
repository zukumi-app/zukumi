import * as fc from 'fast-check';
import { inkColors } from '../colors.ts';
import {
  textDirections,
  type Mark,
  type Paragraph,
  type ParagraphAttrs,
  type RichText,
} from '../rich-text.ts';

const anyMarks = fc
  .record({
    bold: fc.boolean(),
    italic: fc.boolean(),
    underline: fc.boolean(),
    strike: fc.boolean(),
    color: fc.option(fc.constantFrom(...inkColors)),
    link: fc.option(fc.constantFrom('https://example.com/', 'mailto:someone@example.com')),
  })
  .map(({ color, link: href, ...switches }): Mark[] => [
    ...(['bold', 'italic', 'underline', 'strike'] as const)
      .filter((type) => switches[type])
      .map((type) => ({ type })),
    ...(color === null ? [] : [{ type: 'color', attrs: { color } } as const]),
    ...(href === null ? [] : [{ type: 'link', attrs: { href } } as const]),
  ]);
const anyList: fc.Arbitrary<ParagraphAttrs | undefined> = fc.option(
  fc.oneof(
    fc.record({ list: fc.constantFrom('bullet', 'number'), level: fc.nat(4) }),
    fc.record({ list: fc.constant('check'), level: fc.nat(4), checked: fc.boolean() }),
  ),
  { nil: undefined },
);
const anyDirection = fc.option(fc.constantFrom(...textDirections), { nil: undefined });
/** Texts of up to six paragraphs with every kind of mark, list and direction. */
export const anyText = fc
  .array(
    fc.tuple(
      anyList,
      anyDirection,
      fc.array(fc.tuple(fc.constantFrom('a', 'Käse', '👩‍👧', ' '), anyMarks), { maxLength: 4 }),
    ),
    { minLength: 1, maxLength: 6 },
  )
  .map((paragraphs) => ({
    type: 'doc' as const,
    content: paragraphs.map(([attrs, direction, nodes]): Paragraph => ({
      type: 'paragraph',
      ...(attrs !== undefined && { attrs }),
      ...(direction !== undefined && { direction }),
      ...(nodes.length > 0 && {
        content: nodes.map(([text, marks]) => ({
          type: 'text' as const,
          text,
          ...(marks.length > 0 && { marks }),
        })),
      }),
    })),
  }));

/** Every character with its look, so that it does not matter how the text is cut into nodes. */
export function looksOf({ content }: RichText): unknown[] {
  return content.map(({ attrs, direction, content: nodes = [] }) => [
    attrs,
    direction,
    nodes.flatMap(({ text, marks = [] }) => text.split('').map((character) => [character, marks])),
  ]);
}
