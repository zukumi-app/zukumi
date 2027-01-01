import {
  inkColors,
  isFreeColor,
  textDirections,
  type AnyInk,
  type Mark as TextMark,
  type Paragraph,
  type ParagraphAttrs,
  type RichText,
  type TextDirection,
} from '@zukumi/model';
import { Schema, type Mark, type Node } from 'prosemirror-model';

export { plainContent } from './start-text';

/**
 * The same nodes and marks as in the stored text. Everything else cannot even be typed. Browsers
 * read and change these elements while someone writes, pasted text never comes this way.
 */
export const editorSchema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'text*',
      attrs: {
        list: { default: null },
        level: { default: 0 },
        checked: { default: false },
        direction: { default: null },
      },
      toDOM: (node) => ['p', { dir: directionIn(node) }, 0],
      parseDOM: [{ tag: 'p' }],
    },
    text: {},
  },
  // In the order of the stored text.
  marks: {
    bold: { toDOM: () => ['strong', 0], parseDOM: [{ tag: 'strong' }] },
    italic: { toDOM: () => ['em', 0], parseDOM: [{ tag: 'em' }] },
    underline: { toDOM: () => ['u', 0], parseDOM: [{ tag: 'u' }] },
    strike: { toDOM: () => ['s', 0], parseDOM: [{ tag: 's' }] },
    color: {
      attrs: { color: {} },
      toDOM: ({ attrs }) => {
        const ink = String(attrs['color']);
        // The canvas can ask for letters nobody sees, also of a colour that is the same on every ground.
        const color = isFreeColor(ink)
          ? `var(--ink-free, ${ink})`
          : `var(--ink-${ink}, var(--zk-color-line-${ink}))`;
        return ['span', { 'data-ink': ink, style: `color: ${color}` }, 0];
      },
      parseDOM: [{ tag: 'span[data-ink]', getAttrs: ({ dataset }) => ({ color: dataset['ink'] }) }],
    },
    size: {
      attrs: { share: {} },
      toDOM: ({ attrs }) => {
        const share = String(attrs['share']);
        return ['span', { 'data-share': share, style: `font-size: ${share}em` }, 0];
      },
      parseDOM: [
        {
          tag: 'span[data-share]',
          getAttrs: ({ dataset }) => ({ share: Number(dataset['share']) }),
        },
      ],
    },
    link: {
      attrs: { href: {} },
      // What someone writes behind a link does not belong to it.
      inclusive: false,
      // Without an address, so that a click only moves the caret.
      toDOM: ({ attrs }) => ['a', { 'data-link': String(attrs['href']) }, 0],
      parseDOM: [{ tag: 'a[data-link]', getAttrs: ({ dataset }) => ({ href: dataset['link'] }) }],
    },
  },
});

export function contentOf(doc: Node): RichText {
  return { type: 'doc', content: doc.children.map(paragraphOf) };
}

function paragraphOf(node: Node): Paragraph {
  const attrs = listOf(node);
  const direction = directionIn(node);
  const content = node.children.map(({ text = '', marks }) => ({
    type: 'text' as const,
    text,
    ...(marks.length > 0 && { marks: marks.map(textMarkOf) }),
  }));
  return {
    type: 'paragraph',
    ...(attrs !== null && { attrs }),
    ...(direction !== null && { direction }),
    ...(content.length > 0 && { content }),
  };
}

const lists = ['bullet', 'number', 'check'] as const satisfies readonly ParagraphAttrs['list'][];
const plainMarks = ['bold', 'italic', 'underline', 'strike'] as const;

/** `null` for a line that belongs to no list. */
export function listOf({ attrs }: Node): ParagraphAttrs | null {
  const list = lists.find((known) => known === attrs['list']);
  if (list === undefined) return null;
  const level = Number(attrs['level']);
  return { list, level, ...(list === 'check' && { checked: attrs['checked'] === true }) };
}

/** `null` if the first letter decides. */
export function directionIn({ attrs }: Node): TextDirection | null {
  return textDirections.find((known) => known === attrs['direction']) ?? null;
}

function textMarkOf({ type, attrs }: Mark): TextMark {
  const plain = plainMarks.find((name) => name === type.name);
  if (plain !== undefined) return { type: plain };
  if (type.name === 'link') return { type: 'link', attrs: { href: String(attrs['href']) } };
  if (type.name === 'size') return { type: 'size', attrs: { share: Number(attrs['share']) } };
  const color = inkFrom(attrs['color']);
  // The schema has exactly the marks of the stored text.
  if (color === null) throw new Error(`The editor has no such mark: ${type.name}`);
  return { type: 'color', attrs: { color } };
}

/** `null` for something that is no colour of a text. */
export function inkFrom(value: unknown): AnyInk | null {
  if (typeof value === 'string' && isFreeColor(value)) return value;
  return inkColors.find((ink) => ink === value) ?? null;
}

export function docFrom({ content }: RichText): Node {
  return editorSchema.node(
    'doc',
    null,
    content.map(({ attrs, direction = null, content: nodes = [] }) =>
      editorSchema.node(
        'paragraph',
        { ...attrs, direction },
        nodes.map(({ text, marks = [] }) => editorSchema.text(text, marks.map(editorMark))),
      ),
    ),
  );
}

export function editorMark(mark: TextMark): Mark {
  return editorSchema.mark(mark.type, 'attrs' in mark ? mark.attrs : null);
}
