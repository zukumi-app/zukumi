import type { ObjectKind } from './kinds/index.ts';
import type { RichText, TextNode } from './rich-text.ts';

/** Whether a text is a title without line breaks and lists. */
export function isOneLine(kind: ObjectKind, field: string): boolean {
  return (kind === 'frame' || kind === 'lanes') && field === 'text';
}

/** All words in one line and one size. Older titles can still have several lines. */
export function inOneLine(content: RichText): RichText {
  const [first] = content.content;
  const isPlain = first?.attrs === undefined && !(first?.content ?? []).some(hasSize);
  if (content.content.length === 1 && isPlain) return content;
  const lines = content.content.flatMap(({ content: words = [] }) =>
    words.length === 0 ? [] : [words.map(inBaseSize)],
  );
  const words = lines.flatMap((line, index): TextNode[] =>
    index === 0 ? line : [{ type: 'text', text: ' ' }, ...line],
  );
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        ...(first?.direction !== undefined && { direction: first.direction }),
        ...(words.length > 0 && { content: words }),
      },
    ],
  };
}

function hasSize({ marks = [] }: TextNode): boolean {
  return marks.some(({ type }) => type === 'size');
}

function inBaseSize(node: TextNode): TextNode {
  if (!hasSize(node)) return node;
  const { marks = [], ...words } = node;
  const others = marks.filter(({ type }) => type !== 'size');
  return { ...words, ...(others.length > 0 && { marks: others }) };
}
