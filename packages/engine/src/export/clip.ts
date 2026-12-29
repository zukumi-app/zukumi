import type { Point, Rect } from '@zukumi/model';
import { encloses, type Matrix, placedAt, union, untransformed } from '../geometry.ts';
import type { DrawGroup, DrawItem, LaidOutText } from '../kinds/draw-item.ts';
import { graphemes, hasRightToLeft } from '../text/characters.ts';
import type { PlacedPart, TextLine } from '../text/layout.ts';
import type { TextMeasure } from '../text/measure.ts';

type Item<T extends DrawItem['type']> = Extract<DrawItem, { type: T }>;

/**
 * A drawing without the characters and the parts of pictures that lie outside of the view. A file
 * would still contain them, although nobody sees them.
 */
export function clippedTo(view: Rect, group: DrawGroup, measure: TextMeasure): DrawGroup {
  if (encloses(view, group.bounds)) return group;
  const { matrix, items } = group;
  const [only] = items;
  if (only?.type === 'image') return clippedPicture(view, group, only);
  return {
    ...group,
    items: items.flatMap((item): DrawItem[] => {
      if (item.type === 'text') return clippedText(viewFrom(matrix, view, item), item, measure);
      if (item.type !== 'emoji') return [item];
      const square = { x: 0, y: 0, width: item.size, height: item.size };
      return seenOf(square, viewFrom(matrix, view)) === null ? [] : [item];
    }),
  };
}

/** What is left of a picture gets a place of its own. */
function clippedPicture(view: Rect, group: DrawGroup, item: Item<'image'>): DrawGroup {
  const { crop, width, height } = item;
  const seen = seenOf({ x: 0, y: 0, width, height }, viewFrom(group.matrix, view));
  if (seen === null) return { ...group, items: [] };
  const [across, down] = [crop.width / width, crop.height / height];
  const left = {
    x: crop.x + seen.x * across,
    y: crop.y + seen.y * down,
    width: seen.width * across,
    height: seen.height * down,
  };
  return {
    ...group,
    matrix: placedAt(group.matrix, seen),
    items: [{ ...item, crop: left, width: seen.width, height: seen.height }],
  };
}

function clippedText(
  view: readonly Point[],
  item: Item<'text'>,
  measure: TextMeasure,
): Item<'text'>[] {
  const { text } = item;
  const { layout } = text;
  // Every line keeps its place in the list, because that says how far down it stands.
  const lines = layout.lines.map((line, index) => {
    const y = layout.offsetTop + index * layout.lineHeight;
    return clippedLine(line, { text, view, y, measure });
  });
  const isEmpty = lines.every(({ parts, marker }) => parts.length === 0 && marker === null);
  return isEmpty ? [] : [{ ...item, text: { ...text, layout: { ...layout, lines } } }];
}

interface LineSurroundings {
  readonly text: LaidOutText;
  /** From the text box. */
  readonly view: readonly Point[];
  readonly y: number;
  readonly measure: TextMeasure;
}

function clippedLine(line: TextLine, { text, view, y, measure }: LineSurroundings): TextLine {
  const { layout, boxWidth, paragraphs } = text;
  const isLeftToRight = line.direction === 'ltr';
  /** How far something is to be seen, from the side where the paragraph starts reading. */
  const seenFrom = (start: number, width: number): readonly [number, number] | null => {
    const x = isLeftToRight ? start : boxWidth - start - width;
    const seen = seenOf({ x, y, width, height: layout.lineHeight }, view);
    if (seen === null) return null;
    const near = isLeftToRight ? seen.x : boxWidth - seen.x - seen.width;
    return [near, near + seen.width];
  };
  const { marker, inset, width } = line;
  const seen = seenFrom(inset, width);
  const paragraph = paragraphs[line.paragraph] ?? '';
  const pieces = seen === null ? [] : piecesOf(line, paragraph, layout.fontSize, measure);
  return {
    ...withPieces(
      line,
      pieces,
      pieces.filter(({ x, end }) => seen !== null && end > seen[0] && x < seen[1]),
    ),
    marker: marker !== null && seenFrom(marker.x, marker.width) !== null ? marker : null,
  };
}

/** Characters that stay or go together. */
interface Piece {
  readonly part: PlacedPart;
  readonly from: number;
  readonly to: number;
  /** From the side where the paragraph starts reading, like the end. */
  readonly x: number;
  readonly end: number;
}

function piecesOf(
  line: TextLine,
  paragraph: string,
  fontSize: number,
  measure: TextMeasure,
): Piece[] {
  const divide = dividerFor(line, paragraph.slice(line.start, line.end));
  let reached = line.inset;
  return line.parts.flatMap((part): Piece[] => {
    const to = Math.min(part.end, line.end);
    if (part.start >= to) return [];
    const start = reached;
    reached += part.width;
    const whole = { part, from: part.start, to, x: start, end: reached };
    if (divide === null) return [{ ...whole, x: line.inset, end: line.inset + line.width }];
    if (part.isPicture) return [whole];
    const placeOf = (offset: number): number =>
      start + measure.width(paragraph.slice(part.start, offset), fontSize, part.look.face);
    let from = part.start;
    return divide(paragraph.slice(part.start, to)).map((content) => {
      const piece = { part, from, to: from + content.length, x: placeOf(from) };
      from = piece.to;
      return { ...piece, end: placeOf(from) };
    });
  });
}

/**
 * Joined letters look different without their neighbours, so such words stay whole. Null if only the
 * browser knows where in the line a character stands, as with several directions.
 */
function dividerFor(
  { direction }: TextLine,
  content: string,
): ((text: string) => readonly string[]) | null {
  if (direction === 'ltr' && !hasRightToLeft(content)) return graphemes;
  const isMixed = Array.from(content).some(
    (character) => /[\p{L}\p{N}]/u.test(character) && !hasRightToLeft(character),
  );
  return direction === 'rtl' && !isMixed ? (text) => text.match(/\s*\S+|\s+$/gu) ?? [] : null;
}

function withPieces(line: TextLine, all: readonly Piece[], kept: readonly Piece[]): TextLine {
  const [first, last] = [kept[0], kept.at(-1)];
  if (first === undefined || last === undefined) {
    const { start } = line;
    return { ...line, end: start, next: start, hyphen: false, width: 0, parts: [], pictures: [] };
  }
  if (kept.length === all.length) return line;
  const isAtEnd = last === all.at(-1);
  const parts = [...Map.groupBy(kept, ({ part }) => part)].map(([part, pieces]) => {
    const [start, end] = [pieces[0] ?? first, pieces.at(-1) ?? last];
    return { ...part, start: start.from, end: end.to, width: end.end - start.x };
  });
  return {
    ...line,
    start: first.from,
    end: last.to,
    next: last.to,
    hyphen: line.hyphen && isAtEnd,
    inset: first.x,
    width: (isAtEnd ? line.inset + line.width : last.end) - first.x,
    parts,
    pictures: line.pictures.filter(({ start, end }) => start >= first.from && end <= last.to),
  };
}

/** The corners of the view, as something at this place on the board sees them. */
function viewFrom(
  matrix: Matrix,
  { x, y, width, height }: Rect,
  place: Point & { readonly turn?: number; readonly scale?: number } = { x: 0, y: 0 },
): Point[] {
  const { scale = 1 } = place;
  const own = placedAt(matrix, place);
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ].map((corner) => {
    const at = untransformed(own, corner);
    return { x: at.x / scale, y: at.y / scale };
  });
}

/** The smallest rectangle around what is to be seen of another one, null if that is nothing. */
function seenOf({ x, y, width, height }: Rect, view: readonly Point[]): Rect | null {
  const sides: ((point: Point) => number)[] = [
    (point) => point.x - x,
    (point) => x + width - point.x,
    (point) => point.y - y,
    (point) => y + height - point.y,
  ];
  const corners = sides.reduce(cutAt, view);
  const seen = union(corners.map((corner) => ({ ...corner, width: 0, height: 0 })));
  return seen === null || seen.width <= 0 || seen.height <= 0 ? null : seen;
}

/** Leaves what is not beyond one side, where the distance is negative. */
function cutAt(corners: readonly Point[], distanceOf: (point: Point) => number): readonly Point[] {
  return corners.flatMap((corner, index) => {
    const before = corners.at(index - 1) ?? corner;
    const [from, to] = [distanceOf(before), distanceOf(corner)];
    const inside = to >= 0 ? [corner] : [];
    if (from >= 0 === to >= 0) return inside;
    const share = from / (from - to);
    const x = before.x + share * (corner.x - before.x);
    const y = before.y + share * (corner.y - before.y);
    return [{ x, y }, ...inside];
  });
}
