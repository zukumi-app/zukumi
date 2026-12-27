import type { StyledRun, TextLine } from '../text/index.ts';

/** Characters of a line in one look. */
export interface Span {
  readonly content: string;
  readonly look: StyledRun;
  /** From the side where the paragraph starts reading. */
  readonly start: number;
  readonly width: number;
}

/** Joins what looks the same, with pictures in between. A line of spaces has none. */
export function spansOf({ parts, inset, end, hyphen, width }: TextLine, paragraph: string): Span[] {
  const visible = parts.filter(({ start }) => start < end);
  if (visible.every((part) => paragraph.slice(part.start, part.end).trim() === '')) return [];
  const spans: Span[] = [];
  let reached = inset;
  for (const part of visible) {
    const content = paragraph.slice(part.start, Math.min(part.end, end));
    const last = spans.at(-1);
    if (last?.look === part.look) {
      const joined = { content: last.content + content, width: last.width + part.width };
      spans[spans.length - 1] = { ...last, ...joined };
    } else {
      spans.push({ content, look: part.look, start: reached, width: part.width });
    }
    reached += part.width;
  }
  const last = spans.at(-1);
  if (!hyphen || last === undefined) return spans;
  const divided = { content: `${last.content}-`, width: inset + width - last.start };
  return [...spans.slice(0, -1), { ...last, ...divided }];
}
