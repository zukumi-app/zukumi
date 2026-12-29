import { tokens } from '@zukumi/design';
import { labelsOf, type Density, type ObjectOf, type Point, type Rect } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { fittingLines } from './fitting-lines.ts';
import type { DrawContext, KindView, SizeOf } from './kind-view.ts';
import { ellipsePath, placedPath, roundedPath } from './paths.ts';
import { figureWidth } from './figure-size.ts';
import { figureItems } from './person-figure.ts';

const LEAST_HEIGHT = tokens.boardObjects.card.height;
const GAP = 8;

interface Measures {
  readonly radius: number;
  readonly padding: number;
  readonly smallGap: number;
  /** Sizes of the letters. */
  readonly title: number;
  readonly text: number;
  readonly small: number;
  /** Free room beside and above the words of a label. */
  readonly label: Point;
  readonly check: number;
}
const MEASURES: Readonly<Record<Density, Measures>> = {
  compact: {
    ...{ radius: 6, padding: 12, smallGap: 4, title: 16, text: 14, small: 13 },
    ...{ label: { x: 8, y: 2 }, check: 16 },
  },
  regular: {
    ...{ radius: 12, padding: 16, smallGap: 8, title: 26, text: 20, small: 20 },
    ...{ label: { x: 12, y: 2 }, check: 24 },
  },
};

/** The figure of the person in charge and the gap behind it. */
function figureRoom({ check, smallGap }: Measures): number {
  return figureWidth(check) + smallGap;
}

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
  const { padding, smallGap, label, check } = MEASURES[props.density];
  const labels = new Map<string, Rect>();
  const right = props.width - padding;
  let [x, y] = [padding, padding];
  let lineHeight = 0;
  for (const { id } of labelsOf(props)) {
    const text = sizeOf(labelField(id));
    const width = Math.min(text.width + 2 * label.x, right - padding);
    const height = text.height + 2 * label.y;
    if (x > padding && x + width > right) [x, y] = [padding, y + lineHeight + smallGap];
    labels.set(id, { x, y, width, height });
    x += width + smallGap;
    lineHeight = height;
  }
  const title = labels.size === 0 ? padding : y + lineHeight + GAP;
  const afterTitle = title + sizeOf('text').height;
  const written = sizeOf('description');
  const nextText = afterTitle + smallGap;
  const description = written.width === 0 ? null : nextText;
  const afterTexts = description === null ? afterTitle : description + written.height;
  const hasFooter = props.done || props.due !== null || props.assignee !== null;
  const footerHeight = hasFooter ? GAP + check : 0;
  const height = Math.max(LEAST_HEIGHT, afterTexts + footerHeight + padding);
  return { labels, title, description, nextText, footer: height - padding - check, height };
}

/** How wide a card has to be for texts of this width, 0 without any. */
export function widthForCard({ props }: Card, ...texts: readonly number[]): number {
  const widest = Math.max(...texts);
  return widest === 0 ? 0 : widest + 2 * MEASURES[props.density].padding;
}

function cornerOfLabel(place: Rect | undefined, { padding, label }: Measures): Point {
  const { x, y } = place ?? { x: padding, y: padding };
  return { x: x + label.x, y: y + label.y };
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
    const measures = MEASURES[props.density];
    const { padding, smallGap, check } = measures;
    const inner = { x: padding, width: Math.max(1, props.width - 2 * padding) };
    const usual = { scale: 1, height: null, align: 'start', growsTo: null } as const;
    const small = { ...usual, attempts: fixedSize(measures.small), color: 'note-meta' } as const;
    switch (field) {
      case 'text':
        return {
          ...usual,
          ...inner,
          y: layout.title,
          attempts: fixedSize(measures.title),
          color: 'note-ink',
        };
      case 'description':
        return {
          ...usual,
          ...inner,
          y: layout.nextText,
          attempts: fixedSize(measures.text),
          color: 'note-meta',
        };
      case 'due': {
        const start = padding + (props.done ? check + smallGap : 0);
        return { ...small, x: start, y: layout.footer, width: inner.width };
      }
      case 'assignee':
        return {
          ...small,
          x: padding + figureRoom(measures),
          width: Math.max(1, inner.width - figureRoom(measures)),
          y: layout.footer,
          align: 'end',
        };
      default:
        return {
          ...small,
          ...cornerOfLabel(layout.labels.get(field.slice(labelField('').length)), measures),
          width: Math.max(1, inner.width - 2 * measures.label.x),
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
    const { radius, padding, smallGap, check } = MEASURES[props.density];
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
        path: roundedPath({ x: 0, y: 0, width: props.width, height }, radius),
        fill: `note-${props.color}`,
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      ...[...labels.values()].map((rect): DrawItem => ({
        type: 'path',
        path: roundedPath(rect, rect.height / 2),
        fill: null,
        stroke: { color: 'note-meta', width: 1, style: 'solid' },
      })),
      ...(props.done ? checkMark({ x: padding, y: footer }, check) : []),
      ...figureInCharge(card, context),
      ...fields.flatMap((field): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const { x, y, color } = cardView.textBox(card, field, context.way, context);
        const isInFooter = field === 'due' || field === 'assignee';
        const shown = isInFooter ? fittingLines(text, check + smallGap) : text;
        return [{ type: 'text', text: shown, color, x, y, scale: 1 }];
      }),
    ];
  },

  assigneePlace(card, { layout, boxWidth }, sizeOf) {
    const { inset = 0, width = 0, direction } = layout.lines[0] ?? {};
    const name = direction === 'rtl' ? boxWidth - inset - width : inset;
    const { footer } = cardLayoutOf(card, sizeOf);
    const measures = MEASURES[card.props.density];
    const { padding, smallGap, check } = measures;
    return {
      x: padding + name,
      y: footer - smallGap,
      width: figureRoom(measures) + width,
      height: check + 2 * smallGap,
    };
  },

  roomBelowWords: ({ props }) => MEASURES[props.density].padding,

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
  const { check } = MEASURES[card.props.density];
  const place = { center: x + figureWidth(check) / 2, y: footer, height: check, opacity: 1 };
  return figureItems(assignee, context.figure ?? null, place);
}

/** Shows with its form, not only with its colour, that something is done. */
function checkMark(at: Point, size: number): DrawItem[] {
  const scale = size / 16;
  return [
    {
      type: 'path',
      path: ellipsePath({ ...at, width: size, height: size }),
      fill: 'note-text-green',
      stroke: null,
    },
    {
      type: 'path',
      path: placedPath(
        [
          ['M', 4.5, 8.5],
          ['L', 7, 11],
          ['L', 11.5, 5.5],
        ],
        scale,
        at,
      ),
      fill: null,
      stroke: { color: 'note-white', width: 2 * scale, style: 'solid' },
    },
  ];
}
