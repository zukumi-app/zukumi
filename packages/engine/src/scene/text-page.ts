import { tokens } from '@zukumi/design';
import type { BoardObject, Direction, ObjectOf, RichText } from '@zukumi/model';
import type { DrawItem, PathCommand } from '../kinds/draw-item.ts';
import type { TextPart, TextPlace } from '../kinds/kind-view.ts';
import { roundedPath } from '../kinds/paths.ts';
import { codeSize, textView } from '../kinds/text.ts';
import {
  fixedSize,
  lineHeightOf,
  linesHeight,
  styledParagraphs,
  type StyledParagraph,
} from '../text/index.ts';
import { NO_WAY, NOTHING_LAID_OUT, type TextTools } from './scene-object.ts';
import { layOutText, wholeWidth } from './text-drawing.ts';

/** What a text looks like without its signs, in the coordinates of its object. */
export interface TextPage {
  /** At least that of its characters, so that nothing moves when somebody goes on writing. */
  readonly height: number;
  readonly items: readonly DrawItem[];
}

interface Sheet {
  readonly place: TextPlace;
  readonly em: number;
  /** Side of the first column. */
  readonly direction: Direction;
  readonly tools: TextTools;
}

/** By level, all in em: the size of the letters, and the least distance to what is above and below. */
const LOOKS = [
  { size: 1, above: 0.6, below: 0.6 },
  { size: 1.7, above: 1.1, below: 0.6 },
  { size: 1.25, above: 1.1, below: 0.5 },
  { size: 1, above: 0.9, below: 0.3 },
] as const;
const CELL = { above: 0.4, beside: 0.6 } as const;
const CODE = { label: 0.9, inset: 0.75 } as const;
const QUOTE = { line: 0.15, inset: 1 } as const;
const SEPARATOR = 0.8;

type Remembered<About, Found> = (
  about: About,
  key: string,
  tools: TextTools,
  find: () => Found,
) => Found;

/** What has been found out about something counts for as long as key and tools stay the same. */
function remembered<About extends object, Found>(): Remembered<About, Found> {
  const known = new WeakMap<About, { key: string; tools: TextTools; found: Found }>();
  return (about, key, tools, find) => {
    const before = known.get(about);
    if (before?.key === key && before.tools === tools) return before.found;
    const found = find();
    known.set(about, { key, tools, found });
    return found;
  };
}
const pages = remembered<readonly TextPart[], TextPage>();
const heights = remembered<RichText, number>();
const widestCells = remembered<Rows, readonly number[]>();

/** Every part is a text of its own, because all letters of a text have the same size. */
export function pageOf(
  object: ObjectOf<'text'> & Pick<BoardObject, 'texts'>,
  parts: readonly TextPart[],
  direction: Direction,
  tools: TextTools,
): TextPage {
  const { width, fontSize: em, color } = object.props;
  const key = [width, em, color, direction].join();
  const place = textView.textBox(object, 'text', NO_WAY, { sizeOf: NOTHING_LAID_OUT });
  const { items, height } = pages(parts, key, tools, () =>
    laidOut(parts, { place, em, direction, tools }),
  );
  const content = object.texts['text']?.content;
  if (content === undefined) return { items, height };
  const written = heights(content, key, tools, () =>
    linesHeight(layOutText(styledParagraphs(content), place, tools).layout),
  );
  return { items, height: Math.max(height, written) };
}

function laidOut(parts: readonly TextPart[], sheet: Sheet): TextPage {
  const { place, em } = sheet;
  const items: DrawItem[] = [];
  let [height, distance] = [0, 0];
  for (const part of parts) {
    const { size, above, below } = LOOKS[part.type === 'words' ? part.level : 0];
    if (items.length > 0) height += Math.max(distance, above) * em;
    const own = partAt(part, size * em, { ...sheet, place: { ...place, y: place.y + height } });
    items.push(...own.items);
    height += own.height;
    distance = below;
  }
  return { height, items };
}

function partAt(part: TextPart, fontSize: number, sheet: Sheet): TextPage {
  switch (part.type) {
    case 'words':
      return wordsAt(sheet.place, part.paragraphs, fontSize, sheet.tools);
    case 'table':
      return tableAt(part, sheet);
    case 'code':
      return codeAt(part, sheet);
    case 'quote':
      return quoteAt(part.parts, sheet);
    case 'separator':
      return separatorAt(sheet);
  }
}

function wordsAt(
  place: TextPlace,
  paragraphs: readonly StyledParagraph[],
  fontSize: number,
  tools: TextTools,
): TextPage {
  const isPartlyCode = paragraphs.some(({ runs }) => runs.some(({ face }) => face === 'mono'));
  if (isPartlyCode) tools.onLaterFace?.('mono');
  const text = layOutText(paragraphs, { ...place, attempts: fixedSize(fontSize) }, tools);
  const { x, y, color } = place;
  return {
    height: linesHeight(text.layout),
    items: [{ type: 'text', text, color, x, y, scale: 1 }],
  };
}

/** In a box of its own, unless the whole sheet is a program. */
function codeAt(
  { label, paragraphs }: Extract<TextPart, { type: 'code' }>,
  { place, em, tools }: Sheet,
): TextPage {
  if (place.isCode === true) return wordsAt(place, paragraphs, codeSize(em), tools);
  const inset = CODE.inset * em;
  const wholeWords = { ...tools, splitWord: () => [] };
  const width = Math.max(1, place.width - 2 * inset);
  const inner = { ...place, x: place.x + inset, y: place.y + inset, width };
  const above =
    label === null
      ? { height: 0, items: [] }
      : wordsAt({ ...inner, color: 'ink-soft' }, [label], CODE.label * em, wholeWords);
  const below = { ...inner, y: inner.y + above.height, isCode: true };
  const lines = wordsAt(below, paragraphs, codeSize(em), tools);
  const height = above.height + lines.height + 2 * inset;
  const path = roundedPath({ ...place, height }, tokens.rounded.sm);
  const box = { type: 'path', path, fill: 'sunken', stroke: null } as const;
  return { height, items: [box, ...above.items, ...lines.items] };
}

/** Behind a line from its top to its bottom. */
function quoteAt(parts: readonly TextPart[], sheet: Sheet): TextPage {
  const { place, em, direction } = sheet;
  const inset = QUOTE.inset * em;
  const width = Math.max(1, place.width - inset);
  const isLeft = direction === 'ltr';
  const inner = { ...place, x: isLeft ? place.x + inset : place.x, width };
  const { height, items } = laidOut(parts, { ...sheet, place: inner });
  const lineWidth = QUOTE.line * em;
  const x = isLeft ? place.x + lineWidth / 2 : place.x + place.width - lineWidth / 2;
  const path: PathCommand[] = [
    ['M', x, place.y],
    ['L', x, place.y + height],
  ];
  return { height, items: [line(path, 'frame-line', lineWidth), ...items] };
}

/** In the middle of the room that it takes. */
function separatorAt({ place: { x, y, width }, em }: Sheet): TextPage {
  const height = SEPARATOR * em;
  const path: PathCommand[] = [
    ['M', x, y + height / 2],
    ['L', x + width, y + height / 2],
  ];
  return { height, items: [line(path, 'frame-line')] };
}

type Table = Extract<TextPart, { type: 'table' }>;
type Rows = Table['rows'];

function tableAt({ rows, sides }: Table, { place, em, ...sheet }: Sheet): TextPage {
  const columns = columnsOf(rows, { place, em, ...sheet });
  const items: DrawItem[] = [];
  const lines: PathCommand[][] = [];
  let bottom = place.y;
  for (const row of rows) {
    const y = bottom + CELL.above * em;
    const cells = row.map((cell, index) => {
      const align = sides[index] ?? place.align;
      return wordsAt({ ...place, ...columns[index], y, align }, [cell], em, sheet.tools);
    });
    items.push(...cells.flatMap((cell) => cell.items));
    bottom = y + Math.max(lineHeightOf(em), ...cells.map(({ height }) => height)) + CELL.above * em;
    lines.push([
      ['M', place.x, bottom],
      ['L', place.x + place.width, bottom],
    ]);
  }
  const [head = [], ...others] = lines;
  const drawn = [line(head, 'frame-line'), line(others.flat(), 'line')];
  return { height: bottom - place.y, items: [...items, ...drawn] };
}

function line(path: readonly PathCommand[], color: 'frame-line' | 'line', width = 1): DrawItem {
  return { type: 'path', path, fill: null, stroke: { color, width, style: 'solid' } };
}

/** Where the words of each column begin, and how much room they have. */
function columnsOf(rows: Rows, sheet: Sheet): Pick<TextPlace, 'x' | 'width'>[] {
  const { place, em, direction, tools } = sheet;
  const beside = CELL.beside * em;
  // They stay the same while somebody drags the side of the text.
  const widest = widestCells(rows, String(em), tools, () => widestOf(rows, sheet));
  const needed = widest.map((width) => Math.ceil(width) + beside);
  let start = 0;
  return sharesOf(needed, place.width).map((share) => {
    const width = Math.max(1, share - beside);
    const x = place.x + (direction === 'rtl' ? place.width - start - width : start);
    start += share;
    return { x, width };
  });
}

/** How wide the widest cell of each column would be if no line had to break. */
function widestOf(rows: Rows, { place, tools }: Sheet): readonly number[] {
  const widest: number[] = [];
  for (const [index, cell] of rows.flatMap((row) => [...row.entries()])) {
    widest[index] = Math.max(widest[index] ?? 0, wholeWidth([cell], place, tools));
  }
  return widest;
}

/** Narrow columns get all the room they need, and the others share what is left. */
function sharesOf(needed: readonly number[], room: number): number[] {
  let [left, most] = [room, room];
  for (const [index, width] of needed.toSorted((a, b) => a - b).entries()) {
    most = left / (needed.length - index);
    if (width > most) break;
    left -= width;
  }
  const widths = needed.map((width) => Math.min(width, most));
  const stretch = room / widths.reduce((sum, width) => sum + width, 0);
  return widths.map((width) => width * stretch);
}
