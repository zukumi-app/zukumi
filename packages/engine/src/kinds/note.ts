import { tokens } from '@zukumi/design';
import { assigneesOf, kinds, labelsOf, noteAuthorOf, type Id, type ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { attemptsUpTo, fixedSize, lineHeightOf, linesHeight } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { fittingLines } from './fitting-lines.ts';
import {
  FOOTER_SIZE,
  footerCaptions,
  footerWords,
  isBesideCircles,
  isInFooter,
  LABEL_EDGE,
  widthOfWords,
} from './footer-words.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import {
  circleRow,
  rowWidth,
  slotBox,
  slotCaptions,
  slotsOf,
  smallCircle,
  squareOf,
  type CirclePlace,
} from './circle-size.ts';
import { inkOn } from './ink-name.ts';
import type { DrawContext, KindView } from './kind-view.ts';
import { ellipsePath, placedPath } from './paths.ts';

type Note = ObjectOf<'note'>;

const PADDING = tokens.components.note.padding;
/** Always free, so that text never jumps once something stands there. */
const FOOTER = 24;
const DOT = 4;
const MORE_TEXT_WIDTH = 5 * DOT;
/** Close to the text, so that the words also stand on a sheet whose lower corners are raised. */
const ABOVE_FOOTER = 1;
/** Between the circles of those in charge and what stands on the left. */
const BESIDE_CIRCLE = 6;

/** How much of the footer its words may take. While nobody may be named, no gap tells how many there are. */
function roomForWords(note: Note, isBeside: boolean): number {
  const circles = rowWidth(slotsOf(note).length, smallCircle.size);
  // The dots for more text always have their room.
  const others = isBeside ? circles + BESIDE_CIRCLE : MORE_TEXT_WIDTH;
  return sizeAtScaleOne(note).width - 2 * PADDING - others;
}

/** Where the circles of those in charge stand, at scale 1. They fill the height of the footer. */
function circlePlaces(note: Note, down = 0): CirclePlace[] {
  const { width, height } = sizeAtScaleOne(note);
  const { length: count } = slotsOf(note);
  const x = width - PADDING - rowWidth(count, smallCircle.size);
  return circleRow({ ...smallCircle, x, y: height - FOOTER + down }, count);
}

function sizeAtScaleOne({ props }: Note): { width: number; height: number } {
  const { width, height } = kinds.note.size({ ...props, scale: 1 });
  // Notes always have a height of their own.
  return { width, height: Number(height) };
}

/** Beside somebody in charge there is only room for a short name. */
function authorName(
  note: Id,
  author: Id | null,
  isShort: boolean,
  tools: Parameters<NonNullable<KindView<'note'>['captions']>>[1],
): string | null {
  const whole = author === null ? null : (tools.noteAuthor?.(note, author) ?? null);
  if (author === null || whole === null || !isShort) return whole;
  return tools.personName(author) ?? whole;
}

export const noteView: KindView<'note'> = {
  captions(note, tools): Readonly<Record<string, string>> {
    const { id, props } = note;
    const circles = slotCaptions(note, tools);
    const isBeside = Object.keys(circles).length > 0;
    const name = authorName(id, noteAuthorOf(props), isBeside, tools);
    const labels = labelsOf(props).map(({ value }) => value);
    return { ...footerCaptions(name, labels, isBeside), ...circles };
  },

  textBox(note, field) {
    const { width, height } = sizeAtScaleOne(note);
    if (isInFooter(field)) {
      const room = roomForWords(note, isBesideCircles(field));
      return {
        x: PADDING,
        y: height - FOOTER + ABOVE_FOOTER,
        scale: note.props.scale,
        width: widthOfWords(field, room, labelsOf(note.props).length),
        height: null,
        align: 'start',
        attempts: fixedSize(FOOTER_SIZE),
        color: inkOn(note.props.color),
        growsTo: null,
      };
    }
    const circle = slotBox(note, field, circlePlaces(note), note.props.scale);
    if (circle !== null) return circle;
    return {
      x: PADDING,
      y: PADDING,
      scale: note.props.scale,
      width: width - 2 * PADDING,
      height: height - PADDING - FOOTER,
      align: 'center',
      attempts: attemptsUpTo(note.props.fontSizeLimit),
      color: inkOn(note.props.color),
      growsTo: null,
    };
  },

  draw(note, context) {
    const { scale, color } = note.props;
    const { width, height } = sizeAtScaleOne(note);
    const text = context.text('text');
    const paper = { type: 'paper', color: `note-${color}`, scale, width: width * scale } as const;
    const hidesText = text?.layout.overflows === true && !context.expanded;
    if (text === null) {
      return [{ ...paper, height: height * scale }, ...footerItems(note, context, false)];
    }

    const place = {
      type: 'text',
      color: inkOn(color),
      x: PADDING * scale,
      y: PADDING * scale,
      scale,
    } as const;
    const { layout } = text;
    if (layout.overflows && context.expanded) {
      const needed = PADDING + linesHeight(layout) + FOOTER;
      return [
        { ...paper, height: needed * scale },
        { ...place, text },
        ...footerItems(note, context, false, needed - height),
      ];
    }
    return [
      { ...paper, height: height * scale },
      { ...place, text: hidesText ? fittingLines(text, height - PADDING - FOOTER) : text },
      ...footerItems(note, context, hidesText),
    ];
  },

  slotPlaces(note) {
    const { scale } = note.props;
    return circlePlaces(note).map((place) => squareOf(place, scale));
  },

  roomBelowWords(note) {
    const edge = labelsOf(note.props).length === 0 ? 0 : LABEL_EDGE;
    const words = ABOVE_FOOTER + lineHeightOf(FOOTER_SIZE) + edge;
    return (
      (FOOTER - (assigneesOf(note).length === 0 ? words : smallCircle.size)) * note.props.scale
    );
  },

  hit(note, point, tolerance) {
    const { width, height } = sizeAtScaleOne(note);
    const { scale } = note.props;
    const rect = { x: 0, y: 0, width: width * scale, height: height * scale };
    return contains(grow(rect, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};

/**
 * What stands in the footer: who has written the note with its labels, the sign that there is more to
 * read, and on the right who takes care of it. With somebody in charge the sign takes the left side.
 */
function footerItems(note: Note, context: DrawContext, hidesText: boolean, down = 0): DrawItem[] {
  const { width, height } = sizeAtScaleOne(note);
  const top = height - FOOTER + ABOVE_FOOTER + down;
  const middle = top + lineHeightOf(FOOTER_SIZE) / 2;
  const signAt = (center: number): DrawItem[] =>
    hidesText ? moreTextSign(center, middle, note.props) : [];
  const circles = circleItemsOf(note, context, down);
  const room = roomForWords(note, circles !== null);
  const words = footerWords(context.text, room, labelsOf(note.props).length);
  if (circles !== null) {
    const onTheLeft = hidesText ? null : words;
    return [
      ...(onTheLeft?.itemsAt(PADDING, top, note.props) ?? signAt(PADDING + MORE_TEXT_WIDTH / 2)),
      ...circles,
    ];
  }
  if (words === null) return signAt(width / 2);
  if (!hidesText) return words.itemsAt((width - words.width) / 2, top, note.props);
  const sign = signAt(width - PADDING - MORE_TEXT_WIDTH / 2);
  return [...sign, ...words.itemsAt(PADDING, top, note.props)];
}

/** Null while there is nobody to be named. */
function circleItemsOf(note: Note, context: DrawContext, down: number): DrawItem[] | null {
  if (slotsOf(note).every(({ field }) => context.text(field) === null)) return null;
  if (!areLaterPartsHere()) return [];
  return later().slotItems(note, circlePlaces(note, down), context, {
    scale: note.props.scale,
    numberColor: inkOn(note.props.color),
  });
}

/** Three dots: there is more to read. */
function moreTextSign(center: number, middle: number, { color, scale }: Note['props']): DrawItem[] {
  return [-2, 0, 2].map((step) => {
    const [x, y] = [center + step * DOT - DOT / 2, middle - DOT / 2];
    const circle = ellipsePath({ x, y, width: DOT, height: DOT });
    return {
      type: 'path',
      path: placedPath(circle, scale, { x: 0, y: 0 }),
      fill: inkOn(color, 'meta'),
      stroke: null,
    };
  });
}
