import type { AnyPaper } from '@zukumi/model';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import { inkOn } from './ink-name.ts';
import { oneLine, signLike } from './one-line.ts';
import { roundedPath } from './paths.ts';
import { lineHeightOf } from '../text/index.ts';

/** Still to be read at 100 %, where the board is drawn smaller than these numbers. */
export const FOOTER_SIZE = 16;
/** Free above and below the words within the outline of a label. */
export const LABEL_EDGE = 1;
/** Free beside the words within the outline of a label. */
const LABEL_SIDE = 6;
const GAP = 4;
const DIGIT = 10;
const MOST_LABELS = 2;

/** Not fields of the note, because nobody writes them: who has written the note, and its labels. */
const AUTHOR = 'origin';
const LABEL = 'label';
/** The first label once more, for a place beside a long name. */
const SHORT = `${LABEL}/short`;
/** The same words where circles take some of the room. */
const BESIDE = '/beside';

export function footerCaptions(
  name: string | null,
  labels: readonly string[],
  isBeside: boolean,
): Readonly<Record<string, string>> {
  const [first] = labels;
  const words: [field: string, text: string][] = labels
    .slice(0, MOST_LABELS)
    .map((label, index) => [`${LABEL}/${String(index)}`, label]);
  if (name !== null && name !== '') {
    words.push([AUTHOR, name]);
    if (first !== undefined) words.push([SHORT, first]);
  }
  return Object.fromEntries(
    words.map(([field, text]) => [isBeside ? field + BESIDE : field, text]),
  );
}

export const isInFooter = (field: string): boolean =>
  field.startsWith(AUTHOR) || field.startsWith(`${LABEL}/`);

export const isBesideCircles = (field: string): boolean => field.endsWith(BESIDE);

/** Room for the number of labels that are not shown. */
function countWidth(hidden: number): number {
  return hidden <= 0 ? 0 : GAP + DIGIT * (1 + String(hidden).length);
}

/** How wide the words may get, with room for the sign that they go on. A name leaves half to labels. */
export function widthOfWords(field: string, room: number, labels: number): number {
  const most = room - FOOTER_SIZE;
  if (field.startsWith(AUTHOR)) return Math.max(1, labels === 0 ? most : room / 2 - FOOTER_SIZE);
  const outline = 2 * LABEL_SIDE + countWidth(labels - 1);
  return Math.max(1, (field.startsWith(SHORT) ? most - room / 2 - GAP : most) - outline);
}

/** Colour of the paper under the words, and the scale of the note. */
interface Paper {
  readonly color: AnyPaper;
  readonly scale: number;
}

export interface FooterWords {
  readonly width: number;
  /** From the upper left corner of the words, at scale 1. */
  itemsAt: (left: number, top: number, paper: Paper) => DrawItem[];
}

type Line = ReturnType<typeof oneLine>;

/** The name, then as many labels as fit in their outlines, then the number of the others. */
export function footerWords(
  textOf: (field: string) => LaidOutText | null,
  room: number,
  labels: number,
): FooterWords | null {
  const read = (field: string): LaidOutText | null => textOf(field) ?? textOf(field + BESIDE);
  const lineOf = (field: string): Line | null => {
    const text = read(field);
    return text === null ? null : oneLine(text, FOOTER_SIZE);
  };
  const like = read(AUTHOR) ?? read(`${LABEL}/0`);
  if (like === null) return null;
  const name = lineOf(AUTHOR);
  const placed: { readonly line: Line; readonly start: number }[] = [];
  let end = name?.width ?? 0;
  const startOfNext = (): number => (end === 0 ? 0 : end + GAP);
  for (let index = 0; index < Math.min(labels, MOST_LABELS); index += 1) {
    const free = room - startOfNext() - 2 * LABEL_SIDE - countWidth(labels - index - 1);
    const lines = [lineOf(`${LABEL}/${String(index)}`), index === 0 ? lineOf(SHORT) : null];
    const line = lines.find((each) => each !== null && each.width <= free) ?? null;
    if (line === null) break;
    const start = startOfNext();
    placed.push({ line, start });
    end = start + line.width + 2 * LABEL_SIDE;
  }
  const hidden = labels - placed.length;
  const count = `+${String(hidden)}`;
  const countStart = startOfNext();
  const width = hidden === 0 ? end : countStart + DIGIT * count.length;
  return {
    width,
    itemsAt: (left, top, paper) => [
      ...(name === null ? [] : wordItems(name, left, top, paper)),
      ...placed.flatMap(({ line, start }) => [
        outlineAt(left + start, top, line.width, paper),
        ...wordItems(line, left + start + LABEL_SIDE, top, paper),
      ]),
      ...(hidden === 0
        ? []
        : [
            textItem(
              signLike(like, count, DIGIT * count.length),
              { x: left + countStart, y: top },
              paper,
            ),
          ]),
    ],
  };
}

function outlineAt(left: number, top: number, words: number, { color, scale }: Paper): DrawItem {
  const height = (lineHeightOf(FOOTER_SIZE) + 2 * LABEL_EDGE) * scale;
  const [x, y] = [left * scale, (top - LABEL_EDGE) * scale];
  return {
    type: 'path',
    path: roundedPath({ x, y, width: (words + 2 * LABEL_SIDE) * scale, height }, height / 2),
    fill: null,
    stroke: { color: inkOn(color, 'meta'), width: scale, style: 'solid' },
  };
}

function wordItems({ parts }: Line, left: number, top: number, paper: Paper): DrawItem[] {
  return parts.map(({ text, start }) => textItem(text, { x: left + start, y: top }, paper));
}

function textItem(
  text: LaidOutText,
  { x, y }: { readonly x: number; readonly y: number },
  { color, scale }: Paper,
): DrawItem {
  return {
    type: 'text',
    text,
    color: inkOn(color),
    x: x * scale,
    y: y * scale,
    scale,
    isExtra: true,
  };
}
