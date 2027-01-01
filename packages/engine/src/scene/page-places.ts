import type { GivenText, Point, Rect } from '@zukumi/model';
import { moved } from '../geometry.ts';
import type { DrawItem } from '../kinds/draw-item.ts';
import type { ParagraphRange, TextLine, TextMeasure, WrittenPlace } from '../text/index.ts';
import type { TextRange } from '../text/lines.ts';
import { characterAt, rangeRects } from '../text/range-rects.ts';

interface PageLine {
  readonly item: Extract<DrawItem, { type: 'text' }>;
  readonly line: TextLine;
  readonly top: number;
}

interface Page {
  readonly items: readonly DrawItem[];
  /** The characters whose signs have a meaning on it, if somebody may have changed them since. */
  readonly foundIn: string | undefined;
}

/** Where people go on writing who point at a page. */
export function writtenAt(
  { items, foundIn }: Page,
  { text, starts }: GivenText,
  point: Point,
  measure: TextMeasure,
): WrittenPlace {
  const seen = characterNear(linesOf(items), point, measure);
  const character = followed(seen, foundIn ?? text, text);
  const paragraph = text.slice(0, character).split('\n').length - 1;
  return { paragraph, at: Math.max(0, character - (starts[paragraph] ?? 0)) };
}

/**
 * The same place in another state of a text. Whatever stands behind a change has moved with it, and
 * for a place within the change its end is the closest that there is.
 */
function followed(place: number, before: string, now: string): number {
  if (before === now) return place;
  const most = Math.min(before.length, now.length);
  let alike = 0;
  while (alike < most && before.at(-1 - alike) === now.at(-1 - alike)) alike += 1;
  const isBehind = place >= before.length - alike;
  return isBehind ? place + now.length - before.length : Math.min(place, now.length - alike);
}

/** In the order in which people read them. */
function linesOf(items: readonly DrawItem[]): PageLine[] {
  return items.flatMap((item) => {
    if (item.type !== 'text') return [];
    const { lines, offsetTop } = item.text.layout;
    const top = item.y + offsetTop;
    return lines.map((line) => ({ item, line, top: top + line.top }));
  });
}

function characterNear(lines: readonly PageLine[], point: Point, measure: TextMeasure): number {
  let [nearest, least] = [0, Infinity];
  for (const [index, line] of lines.entries()) {
    const distance = distanceTo(line, point);
    if (distance < least) [nearest, least] = [index, distance];
  }
  // An empty cell has no character. The end of the words before it is the closest that there is.
  const found = lines.slice(0, nearest + 1).findLast(({ line }) => line.parts.length > 0);
  if (found === undefined) return 0;
  const { item, line } = found;
  const x = found === lines[nearest] ? point.x - item.x : Infinity;
  return writtenFrom(line, characterAt(item.text, line, x, measure));
}

function distanceTo({ item, line, top }: PageLine, { x, y }: Point): number {
  const beyond = (at: number, start: number, length: number): number =>
    Math.max(start - at, 0, at - start - length);
  return Math.hypot(beyond(x, item.x, item.text.boxWidth), beyond(y, top, line.height));
}

function writtenFrom({ parts }: TextLine, character: number): number {
  const look = parts.findLast(({ start }) => start <= character)?.look;
  return look?.written === undefined ? 0 : look.written + character - look.start;
}

/** Where the characters stood in an earlier state. Null with a change in them or on both sides. */
function placeBefore({ start, end }: TextRange, now: string, before: string): TextRange | null {
  if (before.startsWith(now.slice(0, end))) return { start, end };
  const by = before.length - now.length;
  return before.endsWith(now.slice(start)) ? { start: start + by, end: end + by } : null;
}

/** Where characters of a text stand on a page. Nowhere if it does not show them yet. */
export function placesOnPage(
  { items, foundIn }: Page,
  { text, starts }: GivenText,
  { paragraph, start, end }: ParagraphRange,
  measure: TextMeasure,
): Rect[] {
  const first = starts[paragraph] ?? 0;
  const written = { start: first + start, end: first + end };
  const characters = placeBefore(written, text, foundIn ?? text);
  if (characters === null) return [];
  return linesOf(items).flatMap(({ item, line }) => {
    const shown = shownIn(line, characters);
    if (shown === null) return [];
    return rangeRects(item.text, shown, measure).map((rect) => moved(rect, item));
  });
}

/** Those of the written characters that a line shows. */
function shownIn({ paragraph, parts }: TextLine, characters: TextRange): ParagraphRange | null {
  const ranges = parts.flatMap(({ look, ...part }) => {
    if (look.written === undefined) return [];
    const ahead = look.start - look.written;
    const start = Math.max(part.start, characters.start + ahead);
    const end = Math.min(part.end, characters.end + ahead);
    return start < end ? [{ start, end }] : [];
  });
  const [first, last] = [ranges[0], ranges.at(-1)];
  if (first === undefined || last === undefined) return null;
  return { paragraph, start: first.start, end: last.end };
}
