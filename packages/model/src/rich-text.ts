import { z } from 'zod';
import { base64Schema, idSchema, type Base64, type Id } from './base.ts';
import { anyInkSchema } from './colors.ts';
import { sizeShareSchema } from './font-size.ts';
import { storedLinkSchema } from './links.ts';

const switchSchema = z.strictObject({ type: z.enum(['bold', 'italic', 'underline', 'strike']) });
const colorSchema = z.strictObject({
  type: z.literal('color'),
  attrs: z.strictObject({ color: anyInkSchema }),
});
const sizeSchema = z.strictObject({
  type: z.literal('size'),
  attrs: z.strictObject({ share: sizeShareSchema }),
});
/** Marks that make sense before there is any text. */
export const lookMarkSchema = z.discriminatedUnion('type', [switchSchema, colorSchema, sizeSchema]);
export type LookMark = z.infer<typeof lookMarkSchema>;
const markSchema = z.discriminatedUnion('type', [
  switchSchema,
  colorSchema,
  sizeSchema,
  z.strictObject({ type: z.literal('link'), attrs: z.strictObject({ href: storedLinkSchema }) }),
]);
/** Look of some characters. In a text they always come in the same order, each at most once. */
export type Mark = z.infer<typeof markSchema>;

export const listLevels = 5;
const paragraphAttrsSchema = z.strictObject({
  list: z.enum(['bullet', 'number', 'check']),
  level: z
    .int()
    .min(0)
    .max(listLevels - 1),
  /** Only for check lists, and always there. */
  checked: z.boolean().exactOptional(),
});
/** Makes a paragraph an item of a list. */
export type ParagraphAttrs = z.infer<typeof paragraphAttrsSchema>;

/**
 * Numbers the items of lists one after the other. Every level counts for itself. Anything else on the
 * same or a higher level starts it anew.
 */
export function createListCounter(): (attrs: ParagraphAttrs | undefined) => number | null {
  let counts: number[] = [];
  return (attrs) => {
    if (attrs === undefined) {
      counts = [];
      return null;
    }
    const { list, level } = attrs;
    const number = list === 'number' ? (counts[level] ?? 0) + 1 : 0;
    counts = [...Array.from({ length: level }, (_, above) => counts[above] ?? 0), number];
    return list === 'number' ? number : null;
  };
}

/** A paragraph without one follows its first letter. */
export const textDirections = ['ltr', 'rtl'] as const;
export type TextDirection = (typeof textDirections)[number];

export interface TextNode {
  type: 'text';
  text: string;
  marks?: Mark[];
}
export interface Paragraph {
  type: 'paragraph';
  attrs?: ParagraphAttrs;
  direction?: TextDirection;
  content?: TextNode[];
}
export interface RichText {
  type: 'doc';
  content: Paragraph[];
}

const textNodeSchema: z.ZodType<TextNode> = z.looseObject({
  type: z.literal('text'),
  text: z.string().min(1),
  marks: z.array(markSchema).exactOptional(),
});
const paragraphSchema: z.ZodType<Paragraph> = z.looseObject({
  type: z.literal('paragraph'),
  attrs: paragraphAttrsSchema.exactOptional(),
  direction: z.enum(textDirections).exactOptional(),
  content: z.array(textNodeSchema).exactOptional(),
});
export const richTextSchema: z.ZodType<RichText> = z.looseObject({
  type: z.literal('doc'),
  content: z.array(paragraphSchema).min(1),
});

export interface TextField {
  generation: Id;
  content: RichText;
  /** Yjs state of the field without deleted characters. */
  state: Base64;
  /** Updates received later than the state. Whoever loads Yjs folds them in. */
  tail?: Base64[];
}

export const textFieldSchema: z.ZodType<TextField> = z.looseObject({
  generation: idSchema,
  content: richTextSchema,
  state: base64Schema,
  tail: z.array(base64Schema).exactOptional(),
});

/** Fixed bytes of a Yjs document with one empty paragraph, equal in every browser and server. */
export const EMPTY_TEXT_STATE: Base64 = 'AQEAAAcBBHRleHQDCXBhcmFncmFwaAA=';

export function emptyTextField(object: Id): TextField {
  return {
    generation: object,
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    state: EMPTY_TEXT_STATE,
  };
}

export function isBlank(content: RichText): boolean {
  return plainText(content).trim() === '';
}

/** Paragraphs separated by line breaks. */
export function plainText(content: RichText): string {
  return content.content
    .map((paragraph) => (paragraph.content ?? []).map((node) => node.text).join(''))
    .join('\n');
}
