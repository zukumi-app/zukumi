import type { TextLine } from '../../../../packages/engine/src/text/index.ts';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface SeenLine {
  readonly paragraph: number;
  readonly start: number;
  /** End of the last visible character. */
  readonly end: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Reads the lines from the rendered document alone: a lower character starts a new line. */
export function seenLines(root: HTMLElement): SeenLine[] {
  return Array.from(root.querySelectorAll('p')).flatMap((paragraph, index) => {
    const lines: SeenLine[] = [];
    for (const { start, end, text } of charactersOf(paragraph)) {
      const box = boxOf(paragraph, start, end);
      const visible = text.trim() !== '';
      const current = lines.at(-1);
      const middle = (box.top + box.bottom) / 2;
      if (current === undefined || middle > current.bottom) {
        const { top, bottom } = box;
        const [left, right] = visible ? [box.left, box.right] : [Infinity, -Infinity];
        lines.push({
          paragraph: index,
          start,
          end: visible ? end : start,
          left,
          right,
          top,
          bottom,
        });
      } else if (visible) {
        lines[lines.length - 1] = {
          ...current,
          end,
          left: Math.min(current.left, box.left),
          right: Math.max(current.right, box.right),
        };
      }
    }
    return lines;
  });
}

function charactersOf(paragraph: HTMLElement): { start: number; end: number; text: string }[] {
  return Array.from(segmenter.segment(paragraph.textContent), ({ segment, index }) => ({
    start: index,
    end: index + segment.length,
    text: segment,
  }));
}

function boxOf(paragraph: HTMLElement, start: number, end: number): DOMRect {
  const range = document.createRange();
  const [startNode, startOffset] = locate(paragraph, start, 'after');
  const [endNode, endOffset] = locate(paragraph, end, 'before');
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range.getBoundingClientRect();
}

/** At the border of two text nodes, `side` chooses which of them holds the position. */
function locate(paragraph: HTMLElement, offset: number, side: 'before' | 'after'): [Text, number] {
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  let start = 0;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text)) continue;
    const text = node;
    const end = start + text.length;
    if (offset < end || (offset === end && side === 'before')) return [text, offset - start];
    start = end;
  }
  throw new Error('No text at this offset.');
}

/** What a person reads in each line, with the hyphen the layout adds. */
export function readableLines(paragraphs: readonly string[], lines: readonly TextLine[]): string[] {
  return lines.map(
    ({ paragraph, start, end, hyphen }) =>
      (paragraphs[paragraph] ?? '').slice(start, end) + (hyphen ? '-' : ''),
  );
}
