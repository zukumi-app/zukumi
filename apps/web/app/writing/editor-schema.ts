import type { Mark as TextMark, Paragraph, ParagraphAttrs, RichText } from '@zukumi/model';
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
      attrs: { list: { default: null }, level: { default: 0 }, checked: { default: false } },
      toDOM: () => ['p', 0],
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
        const ink = String(attrs.color);
        return [
          'span',
          { 'data-ink': ink, style: `color: var(--ink-${ink}, var(--sr-color-line-${ink}))` },
          0,
        ];
      },
      parseDOM: [{ tag: 'span[data-ink]', getAttrs: ({ dataset }) => ({ color: dataset.ink }) }],
    },
    link: {
      attrs: { href: {} },
      // What someone writes behind a link does not belong to it.
      inclusive: false,
      // Without an address, so that a click only moves the caret.
      toDOM: ({ attrs }) => ['a', { 'data-link': String(attrs.href) }, 0],
      parseDOM: [{ tag: 'a[data-link]', getAttrs: ({ dataset }) => ({ href: dataset.link }) }],
    },
  },
});

export function contentOf(doc: Node): RichText {
  return { type: 'doc', content: doc.children.map(paragraphOf) };
}

function paragraphOf(node: Node): Paragraph {
  const attrs = listOf(node);
  const content = node.children.map(({ text = '', marks }) => ({
    type: 'text' as const,
    text,
    ...(marks.length > 0 && { marks: marks.map(textMarkOf) }),
  }));
  return {
    type: 'paragraph',
    ...(attrs !== null && { attrs }),
    ...(content.length > 0 && { content }),
  };
}

/** `null` for a line that belongs to no list. */
export function listOf({ attrs }: Node): ParagraphAttrs | null {
  const { list, level, checked } = attrs as {
    list: ParagraphAttrs['list'] | null;
    level: number;
    checked: boolean;
  };
  return list === null ? null : { list, level, ...(list === 'check' && { checked }) };
}

function textMarkOf({ type, attrs }: Mark): TextMark {
  // The schema has exactly the marks of the stored text.
  return { type: type.name, ...(Object.keys(attrs).length > 0 && { attrs }) } as TextMark;
}

export function docFrom({ content }: RichText): Node {
  return editorSchema.node(
    'doc',
    null,
    content.map(({ attrs = null, content: nodes = [] }) =>
      editorSchema.node(
        'paragraph',
        attrs,
        nodes.map(({ text, marks = [] }) => editorSchema.text(text, marks.map(editorMark))),
      ),
    ),
  );
}

export function editorMark(mark: TextMark): Mark {
  return editorSchema.mark(mark.type, 'attrs' in mark ? mark.attrs : null);
}
