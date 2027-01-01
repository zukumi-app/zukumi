import { plainParagraph, singlePart } from '../text/index.ts';
import type { LaidOutText } from './draw-item.ts';

interface TextPart {
  readonly text: LaidOutText;
  /** Distance from the corner of the text, at scale 1. */
  readonly start: number;
  readonly down: number;
}

/**
 * The first lines of a text, with three dots after the last of them if there is more. The dots need
 * room beside the text box.
 */
export function firstLines(text: LaidOutText, count: number, moreWidth: number): TextPart[] {
  const { layout, boxWidth } = text;
  const lines = layout.lines.slice(0, count);
  const last = lines.at(-1);
  if (last === undefined) return [];
  const shown = { text: { ...text, layout: { ...layout, lines } }, start: 0, down: 0 };
  if (lines.length === layout.lines.length) return [shown];
  const more = signLike({ ...text, layout: { ...layout, lines: [last] } }, '…', moreWidth);
  const end = last.inset + last.width;
  const start = last.direction === 'rtl' ? boxWidth - end - moreWidth : end;
  return [shown, { text: more, start, down: last.top }];
}

/** A few plain characters of about this width, as large as the given text. */
export function signLike(text: LaidOutText, characters: string, width: number): LaidOutText {
  const { layout } = text;
  const sign = plainParagraph(characters);
  const { length: end } = characters;
  const range = { paragraph: 0, start: 0, end, next: end, hyphen: false };
  const own = { ...range, top: 0, pictures: [], parts: singlePart(sign, width), marker: null };
  const lines = layout.lines
    .slice(0, 1)
    .map((line) => ({ ...line, ...own, direction: 'ltr' as const, inset: 0, width }));
  return { ...text, paragraphs: [sign.text], boxWidth: width, layout: { ...layout, lines } };
}

/** The first line of a text without its place in the text box. */
export function oneLine(
  text: LaidOutText,
  moreWidth: number,
): { readonly parts: readonly TextPart[]; readonly width: number } {
  const { layout } = text;
  const [first, ...others] = layout.lines;
  if (first === undefined || first.width === 0) return { parts: [], width: 0 };
  const line = { ...first, inset: 0, marker: null };
  const own = { ...text, boxWidth: line.width, layout: { ...layout, lines: [line, ...others] } };
  const width = line.width + (others.length === 0 ? 0 : moreWidth);
  return { parts: firstLines(own, 1, moreWidth), width };
}
