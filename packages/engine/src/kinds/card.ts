import { tokens } from '@zukumi/design';
import { labelsOf, type ObjectOf, type Point, type Rect } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { fittingLines } from './fitting-lines.ts';
import type { DrawContext, KindView, SizeOf } from './kind-view.ts';
import { ellipsePath, roundedPath } from './paths.ts';
import { figureWidth } from './figure-size.ts';
import { figureItems } from './person-figure.ts';

const LEAST_HEIGHT = tokens.boardObjects.card.height;
const RADIUS = 6;
const PADDING = 12;
const GAP = 8;
const SMALL_GAP = 4;
const TITLE_SIZE = 16;
const TEXT_SIZE = 14;
const SMALL_SIZE = 13;
/** Free room beside and above the words of a label. */
const LABEL_ROOM = { x: 8, y: 2 };
const CHECK = 16;
/** The figure of the person in charge and the gap behind it. */
const FIGURE_ROOM = figureWidth(CHECK) + SMALL_GAP;

interface CardLayout {
  readonly labels: ReadonlyMap<string, Rect>;
  readonly title: number;
  /** Null without a description. */
  readonly description: number | null;
  /** Where a description begins, or would begin. */
  readonly nextText: number;
  /** Top of the line with the check mark, the day and the person. */
  readonly footer: number;
  readonly height: number;
}

type Card = ObjectOf<'card'>;

function labelField(id: string): string {
  return `label/${id}`;
}

/** Labels first, as many in a line as fit, then the texts one below the other. */
export function cardLayoutOf({ props }: Card, sizeOf: SizeOf): CardLayout {
  const labels = new Map<string, Rect>();
  const right = props.width - PADDING;
  let [x, y] = [PADDING, PADDING];
  let lineHeight = 0;
  for (const { id } of labelsOf(props)) {
    const text = sizeOf(labelField(id));
    const width = Math.min(text.width + 2 * LABEL_ROOM.x, right - PADDING);
    const height = text.height + 2 * LABEL_ROOM.y;
    if (x > PADDING && x + width > right) [x, y] = [PADDING, y + lineHeight + SMALL_GAP];
    labels.set(id, { x, y, width, height });
    x += width + SMALL_GAP;
    lineHeight = height;
  }
  const title = labels.size === 0 ? PADDING : y + lineHeight + GAP;
  const afterTitle = title + sizeOf('text').height;
  const written = sizeOf('description');
  const nextText = afterTitle + SMALL_GAP;
  const description = written.width === 0 ? null : nextText;
  const afterTexts = description === null ? afterTitle : description + written.height;
  const hasFooter = props.done || props.due !== null || props.assignee !== null;
  const footerHeight = hasFooter ? GAP + CHECK : 0;
  const height = Math.max(LEAST_HEIGHT, afterTexts + footerHeight + PADDING);
  return { labels, title, description, nextText, footer: height - PADDING - CHECK, height };
}

/** How wide a card has to be for texts of this width, 0 without any. */
export function widthForCard(...texts: readonly number[]): number {
  const widest = Math.max(...texts);
  return widest === 0 ? 0 : widest + 2 * PADDING;
}

function cornerOfLabel(label: Rect | undefined): Point {
  const { x, y } = label ?? { x: PADDING, y: PADDING };
  return { x: x + LABEL_ROOM.x, y: y + LABEL_ROOM.y };
}

export const cardView: KindView<'card'> = {
  captions({ props }, tools) {
    const { due, assignee } = props;
    const day = new Intl.DateTimeFormat(tools.language, { dateStyle: 'medium', timeZone: 'UTC' });
    const name = assignee === null ? null : tools.personName(assignee);
    return {
      ...Object.fromEntries(labelsOf(props).map(({ id, value }) => [labelField(id), value])),
      ...(due !== null && { due: day.format(new Date(due)) }),
      ...(name !== null && { assignee: name }),
    };
  },

  textBox(card, field, ...[, { sizeOf }]) {
    const { props } = card;
    const layout = cardLayoutOf(card, sizeOf);
    const inner = { x: PADDING, width: Math.max(1, props.width - 2 * PADDING) };
    const usual = { scale: 1, height: null, align: 'start', growsTo: null } as const;
    const small = { ...usual, attempts: fixedSize(SMALL_SIZE), color: 'note-meta' } as const;
    switch (field) {
      case 'text':
        return {
          ...usual,
          ...inner,
          y: layout.title,
          attempts: fixedSize(TITLE_SIZE),
          color: 'note-ink',
        };
      case 'description':
        return {
          ...usual,
          ...inner,
          y: layout.nextText,
          attempts: fixedSize(TEXT_SIZE),
          color: 'note-meta',
        };
      case 'due': {
        const start = PADDING + (props.done ? CHECK + SMALL_GAP : 0);
        return { ...small, x: start, y: layout.footer, width: inner.width };
      }
      case 'assignee':
        return {
          ...small,
          x: PADDING + FIGURE_ROOM,
          width: Math.max(1, inner.width - FIGURE_ROOM),
          y: layout.footer,
          align: 'end',
        };
      default:
        return {
          ...small,
          ...cornerOfLabel(layout.labels.get(field.slice(labelField('').length))),
          width: Math.max(1, inner.width - 2 * LABEL_ROOM.x),
          color: 'note-ink',
        };
    }
  },

  measure(card, sizeOf) {
    return { width: card.props.width, height: cardLayoutOf(card, sizeOf).height };
  },

  draw(card, context) {
    const { props } = card;
    const { labels, footer, height } = cardLayoutOf(card, context.sizeOf);
    const fields = [
      ...[...labels.keys()].map(labelField),
      'text',
      'description',
      'due',
      'assignee',
    ];
    return [
      {
        type: 'path',
        path: roundedPath({ x: 0, y: 0, width: props.width, height }, RADIUS),
        fill: `note-${props.color}`,
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      ...[...labels.values()].map((rect): DrawItem => ({
        type: 'path',
        path: roundedPath(rect, rect.height / 2),
        fill: null,
        stroke: { color: 'note-meta', width: 1, style: 'solid' },
      })),
      ...(props.done ? checkMark(PADDING, footer) : []),
      ...figureInCharge(card, context),
      ...fields.flatMap((field): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const { x, y, color } = cardView.textBox(card, field, context.way, context);
        const isInFooter = field === 'due' || field === 'assignee';
        const shown = isInFooter ? fittingLines(text, CHECK + SMALL_GAP) : text;
        return [{ type: 'text', text: shown, color, x, y, scale: 1 }];
      }),
    ];
  },

  assigneePlace(card, { layout, boxWidth }, sizeOf) {
    const { inset = 0, width = 0, direction } = layout.lines[0] ?? {};
    const name = direction === 'rtl' ? boxWidth - inset - width : inset;
    const { footer } = cardLayoutOf(card, sizeOf);
    return {
      x: PADDING + name,
      y: footer - SMALL_GAP,
      width: FIGURE_ROOM + width,
      height: CHECK + 2 * SMALL_GAP,
    };
  },

  roomBelowWords: () => PADDING,

  hit(card, point, tolerance, { sizeOf }) {
    const { description, footer, height } = cardLayoutOf(card, sizeOf);
    const rect = { x: 0, y: 0, width: card.props.width, height };
    if (!contains(grow(rect, tolerance), point)) return null;
    const isBelowTitle = description !== null && point.y >= description && point.y < footer;
    return { type: 'body', field: isBelowTitle ? 'description' : 'text' };
  },

  opacity: () => 1,
};

/** In front of the name of the person in charge, as long as that can be named. */
function figureInCharge(card: Card, context: DrawContext): DrawItem[] {
  const name = context.text('assignee');
  const { assignee } = card.props;
  if (assignee === null || name === null || cardView.assigneePlace === undefined) return [];
  const { x } = cardView.assigneePlace(card, name, context.sizeOf);
  const { footer } = cardLayoutOf(card, context.sizeOf);
  const place = { center: x + figureWidth(CHECK) / 2, y: footer, height: CHECK, opacity: 1 };
  return figureItems(assignee, context.figure ?? null, place);
}

/** Shows with its form, not only with its colour, that something is done. */
function checkMark(x: number, y: number): DrawItem[] {
  return [
    {
      type: 'path',
      path: ellipsePath({ x, y, width: CHECK, height: CHECK }),
      fill: 'note-text-green',
      stroke: null,
    },
    {
      type: 'path',
      path: [
        ['M', x + 4.5, y + 8.5],
        ['L', x + 7, y + 11],
        ['L', x + 11.5, y + 5.5],
      ],
      fill: null,
      stroke: { color: 'note-white', width: 2, style: 'solid' },
    },
  ];
}
