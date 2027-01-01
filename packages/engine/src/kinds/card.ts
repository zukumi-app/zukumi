import { tokens } from '@zukumi/design';
import {
  assigneesOf,
  cardLetters,
  labelsOf,
  type Density,
  type ObjectOf,
  type Point,
  type Rect,
} from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { fittingLines } from './fitting-lines.ts';
import { inkOn } from './ink-name.ts';
import type { KindView, SizeOf } from './kind-view.ts';
import { ellipsePath, placedPath, roundedPath } from './paths.ts';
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
import { slotItems } from './person-circle.ts';

const LEAST_HEIGHT = tokens.boardObjects.card.height;
const GAP = 8;

interface Measures {
  readonly radius: number;
  readonly padding: number;
  readonly smallGap: number;
  /** Size of the letters beside the texts. */
  readonly small: number;
  /** Free room beside and above the words of a label. */
  readonly label: Point;
  readonly check: number;
  readonly circle: number;
}
const MEASURES: Readonly<Record<Density, Measures>> = {
  compact: {
    ...{ radius: 6, padding: 12, smallGap: 4, small: 13 },
    ...{ label: { x: 8, y: 2 }, check: 16, circle: smallCircle.size },
  },
  regular: {
    ...{ radius: 12, padding: 16, smallGap: 8, small: 20 },
    ...{ label: { x: 12, y: 2 }, check: 24, circle: 30 },
  },
};

/** Where the circles of those in charge stand, a little higher than the line they are in. */
function circlePlaces(card: Card, footer: number): CirclePlace[] {
  const { props } = card;
  const { padding, check, circle } = MEASURES[props.density];
  const y = footer + (check - circle) / 2;
  const { length: count } = slotsOf(card);
  const x = props.width - padding - rowWidth(count, circle);
  return circleRow({ ...smallCircle, x, y, size: circle }, count);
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

/** The day, and the same where circles take some of the room. */
const DUE = 'due';
const DUE_BESIDE = 'due/beside';

function labelField(id: string): string {
  return `label/${id}`;
}

/** Labels first, as many in a line as fit, then the texts one below the other. */
export function cardLayoutOf(card: Card, sizeOf: SizeOf): CardLayout {
  const { props } = card;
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
  const hasFooter = props.done || props.due !== null || assigneesOf(card).length > 0;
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
  captions(card, tools) {
    const { props } = card;
    const { due } = props;
    const day = new Intl.DateTimeFormat(tools.language, { dateStyle: 'medium', timeZone: 'UTC' });
    const circles = slotCaptions(card, tools);
    const dueField = Object.keys(circles).length > 0 ? DUE_BESIDE : DUE;
    return {
      ...Object.fromEntries(labelsOf(props).map(({ id, value }) => [labelField(id), value])),
      ...(due !== null && { [dueField]: day.format(new Date(due)) }),
      ...circles,
    };
  },

  textBox(card, field, ...[, { sizeOf }]) {
    const { props } = card;
    const layout = cardLayoutOf(card, sizeOf);
    const measures = MEASURES[props.density];
    const { padding, smallGap, check } = measures;
    const inner = { x: padding, width: Math.max(1, props.width - 2 * padding) };
    const usual = { scale: 1, height: null, align: 'start', growsTo: null } as const;
    const [ink, meta] = [inkOn(props.color), inkOn(props.color, 'meta')];
    const small = { ...usual, attempts: fixedSize(measures.small), color: meta } as const;
    switch (field) {
      case 'text':
        return {
          ...usual,
          ...inner,
          y: layout.title,
          attempts: fixedSize(cardLetters[props.density].text),
          color: ink,
        };
      case 'description':
        return {
          ...usual,
          ...inner,
          y: layout.nextText,
          attempts: fixedSize(cardLetters[props.density].description),
          color: meta,
        };
      case DUE:
      case DUE_BESIDE: {
        const before = props.done ? check + smallGap : 0;
        const circles = rowWidth(slotsOf(card).length, measures.circle);
        // While nobody may be named, no gap tells how many people there are.
        const behind = field === DUE_BESIDE ? circles + smallGap : 0;
        const width = Math.max(1, inner.width - before - behind);
        return { ...small, x: padding + before, y: layout.footer, width };
      }
      default: {
        const circle = slotBox(card, field, circlePlaces(card, layout.footer));
        return (
          circle ?? {
            ...small,
            ...cornerOfLabel(layout.labels.get(field.slice(labelField('').length)), measures),
            width: Math.max(1, inner.width - 2 * measures.label.x),
            color: ink,
          }
        );
      }
    }
  },

  measure(card, sizeOf) {
    return { width: card.props.width, height: cardLayoutOf(card, sizeOf).height };
  },

  draw(card, context) {
    const { props } = card;
    const { labels, footer, height } = cardLayoutOf(card, context.sizeOf);
    const { radius, padding, smallGap, check } = MEASURES[props.density];
    const fields = [...[...labels.keys()].map(labelField), 'text', 'description', DUE, DUE_BESIDE];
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
        stroke: { color: inkOn(props.color, 'meta'), width: 1, style: 'solid' },
      })),
      ...(props.done ? checkMark({ x: padding, y: footer }, check) : []),
      ...slotItems(card, circlePlaces(card, footer), context, { numberColor: inkOn(props.color) }),
      ...fields.flatMap((field): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const { x, y, color } = cardView.textBox(card, field, context.way, context);
        const isDay = field === DUE || field === DUE_BESIDE;
        const shown = isDay ? fittingLines(text, check + smallGap) : text;
        return [{ type: 'text', text: shown, color, x, y, scale: 1 }];
      }),
    ];
  },

  slotPlaces(card, sizeOf) {
    const { footer } = cardLayoutOf(card, sizeOf);
    return circlePlaces(card, footer).map((place) => squareOf(place));
  },

  roomBelowWords(card) {
    const { padding, check, circle } = MEASURES[card.props.density];
    return assigneesOf(card).length === 0 ? padding : padding - (circle - check) / 2;
  },

  hit(card, point, tolerance, { sizeOf }) {
    const { description, footer, height } = cardLayoutOf(card, sizeOf);
    const rect = { x: 0, y: 0, width: card.props.width, height };
    if (!contains(grow(rect, tolerance), point)) return null;
    const isBelowTitle = description !== null && point.y >= description && point.y < footer;
    return { type: 'body', field: isBelowTitle ? 'description' : 'text' };
  },

  opacity: () => 1,
};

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
