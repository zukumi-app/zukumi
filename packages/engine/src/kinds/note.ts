import { tokens } from '@zukumi/design';
import { kinds, labelsOf, noteAuthorOf, type Id, type ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { attemptsUpTo, fixedSize, lineHeightOf } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { fittingLines } from './fitting-lines.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import { figureWidth } from './figure-size.ts';
import type { DrawContext, KindView } from './kind-view.ts';
import { oneLine } from './one-line.ts';
import { ellipsePath, placedPath } from './paths.ts';

type Note = ObjectOf<'note'>;

const PADDING = tokens.components.note.padding;
/** Always free, so that text never jumps once something stands there. */
const FOOTER = 24;
const DOT = 4;
const MORE_TEXT_WIDTH = 5 * DOT;
/** Not a field of the note, because nobody writes it: who has written the note, and its labels. */
const ORIGIN = 'origin';
/** Who takes care of the note. Their figure in front tells them from the person who has written it. */
const ASSIGNEE = 'assignee';
const FOOTER_SIZE = 12;
/** Close to the text, so that the words also stand on a sheet whose lower corners are raised. */
const ABOVE_FOOTER = 1;
const MOST_LABELS = 2;
/** Share of the footer for the person in charge. The rest is for everything on the left. */
const ASSIGNEE_SHARE = 0.44;
const FIGURE_HEIGHT = 14;
const PERSON = { width: figureWidth(FIGURE_HEIGHT), distance: 3 };

/** How much of the footer its words may take, with room for the sign that they go on. */
function widthInFooter({ props }: Note, field: string, width: number): number {
  const inner = width - 2 * PADDING;
  // The dots for more text always have their room.
  if (props.assignee === null) return inner - MORE_TEXT_WIDTH - FOOTER_SIZE;
  const { width: person, distance } = PERSON;
  return field === ASSIGNEE
    ? inner * ASSIGNEE_SHARE - person - distance - FOOTER_SIZE
    : inner * (1 - ASSIGNEE_SHARE) - 2 * distance - FOOTER_SIZE;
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
  captions({ id, props }, tools): Readonly<Record<string, string>> {
    const assignee = props.assignee === null ? null : tools.personName(props.assignee);
    const name = authorName(id, noteAuthorOf(props), assignee !== null, tools);
    const labels = labelsOf(props).map(({ value }) => value);
    const hidden = labels.length - MOST_LABELS;
    const shown = [name ?? [], labels.slice(0, MOST_LABELS)].flat().join(' · ');
    return {
      ...(shown !== '' && { [ORIGIN]: hidden > 0 ? `${shown} +${String(hidden)}` : shown }),
      ...(assignee !== null && { [ASSIGNEE]: assignee }),
    };
  },

  textBox(note, field) {
    const { width, height } = sizeAtScaleOne(note);
    if (field === ORIGIN || field === ASSIGNEE) {
      return {
        x: PADDING,
        y: height - FOOTER + ABOVE_FOOTER,
        scale: note.props.scale,
        width: widthInFooter(note, field, width),
        height: null,
        align: 'start',
        attempts: fixedSize(FOOTER_SIZE),
        color: 'note-ink',
        growsTo: null,
      };
    }
    return {
      x: PADDING,
      y: PADDING,
      scale: note.props.scale,
      width: width - 2 * PADDING,
      height: height - PADDING - FOOTER,
      align: 'center',
      attempts: attemptsUpTo(note.props.fontSizeLimit),
      color: 'note-ink',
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
      color: 'note-ink',
      x: PADDING * scale,
      y: PADDING * scale,
      scale,
    } as const;
    const { layout } = text;
    if (layout.overflows && context.expanded) {
      const needed = PADDING + layout.lines.length * layout.lineHeight + FOOTER;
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

  assigneePlace(note, name) {
    const { width, height } = sizeAtScaleOne(note);
    const { scale } = note.props;
    const words = oneLine(name, FOOTER_SIZE).width + PERSON.distance + PERSON.width;
    return {
      x: (width - PADDING - words) * scale,
      y: (height - FOOTER) * scale,
      width: words * scale,
      height: FOOTER * scale,
    };
  },

  roomBelowWords: ({ props: { scale } }) =>
    (FOOTER - ABOVE_FOOTER - lineHeightOf(FOOTER_SIZE)) * scale,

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
  const { scale } = note.props;
  const middle = height - FOOTER + ABOVE_FOOTER + lineHeightOf(FOOTER_SIZE) / 2 + down;
  const assignee = note.props.assignee === null ? null : wordsOf(note, ASSIGNEE, context);
  const origin = wordsOf(note, ORIGIN, context);
  const signAt = (center: number): DrawItem[] =>
    hidesText ? moreTextSign(center, middle, scale) : [];
  if (assignee !== null) {
    const start = width - PADDING - assignee.width;
    const onTheLeft = hidesText ? null : origin;
    return [
      ...(onTheLeft?.itemsAt(PADDING, down) ?? signAt(PADDING + MORE_TEXT_WIDTH / 2)),
      ...figureBefore(start, middle, note, context),
      ...assignee.itemsAt(start, down),
    ];
  }
  if (origin === null) return signAt(width / 2);
  if (!hidesText) return origin.itemsAt((width - origin.width) / 2, down);
  const sign = signAt(width - PADDING - MORE_TEXT_WIDTH / 2);
  return [...sign, ...origin.itemsAt(PADDING, down)];
}

/** The figure of the person in charge, in front of the name that begins there. */
function figureBefore(
  start: number,
  middle: number,
  { props: { assignee, scale } }: Note,
  context: DrawContext,
): DrawItem[] {
  if (!areLaterPartsHere()) return [];
  return later().figureItems(assignee ?? '', context.figure ?? null, {
    center: (start - PERSON.distance - PERSON.width / 2) * scale,
    y: (middle - FIGURE_HEIGHT / 2) * scale,
    height: FIGURE_HEIGHT * scale,
    opacity: 1,
  });
}

interface FooterWords {
  readonly width: number;
  itemsAt: (left: number, down: number) => DrawItem[];
}

function wordsOf(note: Note, field: string, context: DrawContext): FooterWords | null {
  const text = context.text(field);
  if (text === null) return null;
  const { y, scale, color } = noteView.textBox(note, field, context.way, context);
  const { parts, width } = oneLine(text, FOOTER_SIZE);
  return {
    width,
    itemsAt: (left, down) =>
      parts.map((part) => ({
        type: 'text',
        text: part.text,
        color,
        x: (left + part.start) * scale,
        y: (y + down) * scale,
        scale,
        isExtra: true,
      })),
  };
}

/** Three dots: there is more to read. */
function moreTextSign(center: number, middle: number, scale: number): DrawItem[] {
  return [-2, 0, 2].map((step) => dot(center + step * DOT, middle, DOT / 2, scale));
}

function dot(x: number, y: number, radius: number, scale: number): DrawItem {
  const rect = { x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius };
  return {
    type: 'path',
    path: placedPath(ellipsePath(rect), scale, { x: 0, y: 0 }),
    fill: 'note-meta',
    stroke: null,
  };
}
