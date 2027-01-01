import type { TextLine } from '@zukumi/engine';
import { sizeWithShare } from '@zukumi/model';
import type { Node } from 'prosemirror-model';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { listOf } from './editor-schema';

/**
 * Pixels between two runs of letters, taken back by the margin. Without any distance some browsers kern
 * the letters of both with each other, which the canvas does not. Elsewhere it would only make them
 * round differently.
 */
const APART = 0.02;

/** Breaks the lines of the field exactly where the canvas breaks them. */
export function lineDecorations(
  doc: Node,
  lines: readonly TextLine[],
  fontSize: number,
): DecorationSet {
  const starts: number[] = [];
  doc.forEach((_paragraph, offset) => {
    starts.push(offset + 1);
  });
  const decorations = lines.flatMap((line, index) => {
    const start = starts[line.paragraph];
    const paragraph = doc.maybeChild(line.paragraph);
    // For a moment the lines can belong to a text that has just changed.
    if (start === undefined || paragraph === null || line.next > paragraph.content.size) return [];
    const isLast = lines[index + 1]?.paragraph !== line.paragraph;
    const parts = partsOf(line, { isLast, offset: start, fontSize });
    if (line.start > 0) return parts;
    const attributes = {
      dir: line.direction,
      // An empty paragraph has nothing that could carry the distance.
      style: line.next === 0 ? `padding-inline-start:${String(line.inset)}px` : '',
    };
    return [Decoration.node(start - 1, start + paragraph.content.size + 1, attributes), ...parts];
  });
  return DecorationSet.create(doc, decorations);
}

/** One element per part: the first carries the distance to the side, the last ends the line. */
function partsOf(
  line: TextLine,
  { isLast, offset, fontSize }: { isLast: boolean; offset: number; fontSize: number },
): Decoration[] {
  return line.parts.map(({ start, end, inset, isPicture, look }, index) => {
    const before = inset + (index === 0 ? line.inset : 0);
    const endsLine = index === line.parts.length - 1 && !isLast;
    const next = line.parts[index + 1];
    const apart = next === undefined || next.isPicture || isPicture ? 0 : APART;
    const classes = [
      endsLine ? 'line-end' : 'run',
      ...(endsLine && line.hyphen ? ['hyphen'] : []),
      ...(isPicture ? ['picture'] : []),
    ];
    return Decoration.inline(
      offset + start,
      offset + end,
      {
        nodeName: 'span',
        class: classes.join(' '),
        style:
          `margin-inline:${String(before)}px ${String(inset - apart)}px;` +
          `padding-inline-end:${String(apart)}px${ownSize(line, look.share, fontSize)}`,
      },
      { inclusiveStart: index === 0, inclusiveEnd: true },
    );
  });
}

/** Only the largest characters make a line higher. All others stand on the same baseline within it. */
function ownSize(line: TextLine, share: number | undefined, fontSize: number): string {
  if (share === undefined) return '';
  const size = sizeWithShare(fontSize, share);
  const height = size === line.fontSize ? line.height : 0;
  return `;font-size:${String(size)}px;line-height:${String(height)}px`;
}

/** The signs of lists, for a field no canvas draws around. The page breaks its lines itself. */
export function signDecorations(doc: Node, lines: readonly TextLine[]): DecorationSet {
  const signs = new Map(
    lines.flatMap(({ paragraph, marker }) =>
      marker === null ? [] : [[paragraph, marker] as const],
    ),
  );
  const decorations: Decoration[] = [];
  doc.forEach((node, at, index) => {
    const marker = signs.get(index);
    const list = listOf(node);
    if (marker === undefined || list === null) return;
    const box = marker.type === 'check' && marker.checked ? '☑' : '☐';
    const sign = marker.type === 'check' ? box : marker.text;
    const style = `--level:${String(list.level)}`;
    decorations.push(Decoration.node(at, at + node.nodeSize, { 'data-sign': sign, style }));
  });
  return DecorationSet.create(doc, decorations);
}
