import * as Y from 'yjs';
import { z } from 'zod';
import { anyInkSchema } from '../colors.ts';
import { sizeShareSchema } from '../font-size.ts';
import { storedLinkSchema } from '../links.ts';
import { listLevels, textDirections, type Mark, type Paragraph } from '../rich-text.ts';

const on = z.literal(true).exactOptional();
const markShape = {
  bold: on,
  italic: on,
  underline: on,
  strike: on,
  color: anyInkSchema.exactOptional(),
  size: sizeShareSchema.exactOptional(),
  link: storedLinkSchema.exactOptional(),
};
const paragraphShape = {
  list: z.enum(['bullet', 'number', 'check']).exactOptional(),
  level: z
    .int()
    .min(0)
    .max(listLevels - 1)
    .exactOptional(),
  checked: on,
  direction: z.enum(textDirections).exactOptional(),
};
const attributesSchema = z.strictObject({ ...markShape, ...paragraphShape });

/**
 * Look of characters as Yjs keeps it. A line break carries the list and the direction of the
 * paragraph it begins. The first paragraph has none in front of it, so its own belong to the element
 * around the text.
 */
export type TextAttributes = z.infer<typeof attributesSchema>;

/** Runs of characters with an equal look. */
export const runsSchema = z.array(
  z.strictObject({ insert: z.string(), attributes: attributesSchema.exactOptional() }),
);
export const elementAttributesSchema = z.strictObject(paragraphShape);

const switches = ['bold', 'italic', 'underline', 'strike'] as const;

export function marksOf(attributes: TextAttributes = {}): Mark[] {
  const { color, size, link } = attributes;
  return [
    ...switches.filter((type) => attributes[type] === true).map((type): Mark => ({ type })),
    ...(color === undefined ? [] : [{ type: 'color', attrs: { color } } as const]),
    ...(size === undefined ? [] : [{ type: 'size', attrs: { share: size } } as const]),
    ...(link === undefined ? [] : [{ type: 'link', attrs: { href: link } } as const]),
  ];
}

export type ParagraphLook = Pick<Paragraph, 'attrs' | 'direction'>;

/** A level or a tick without a list means nothing. */
export function paragraphAttrsOf({
  list,
  level = 0,
  checked,
  direction,
}: TextAttributes): ParagraphLook {
  const own = direction === undefined ? {} : { direction };
  if (list === undefined) return own;
  const attrs = { list, level, ...(list === 'check' && { checked: checked === true }) };
  return { attrs, ...own };
}

export function attributesOfMarks(marks: readonly Mark[] = []): TextAttributes {
  const attributes: TextAttributes = {};
  for (const mark of marks) {
    if (mark.type === 'color') attributes.color = mark.attrs.color;
    else if (mark.type === 'size') attributes.size = mark.attrs.share;
    else if (mark.type === 'link') attributes.link = mark.attrs.href;
    else attributes[mark.type] = true;
  }
  return attributes;
}

export function attributesOfParagraph({ attrs, direction }: ParagraphLook): TextAttributes {
  const own = direction === undefined ? {} : { direction };
  if (attrs === undefined) return own;
  const { list, level, checked } = attrs;
  return { list, level, ...(checked === true && { checked }), ...own };
}

/** Whether a format in the text or an attribute of its element may be there. `null` ends it. */
export function isKnownFormat(content: Y.ContentFormat): boolean {
  return isKnownValue(attributesSchema.shape, content.key, content.value);
}

export function isKnownAttribute(name: string, { content }: Y.Item): boolean {
  if (content instanceof Y.ContentDeleted) return Object.hasOwn(paragraphShape, name);
  if (!(content instanceof Y.ContentAny) || content.arr.length !== 1) return false;
  return isKnownValue(paragraphShape, name, content.arr[0]);
}

function isKnownValue(
  shape: Readonly<Record<string, z.ZodType>>,
  name: string,
  value: unknown,
): boolean {
  if (!Object.hasOwn(shape, name)) return false;
  return value === null || (value !== undefined && shape[name]?.safeParse(value).success === true);
}
