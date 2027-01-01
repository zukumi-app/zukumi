import {
  columnTitleField,
  fromTheLeft,
  kanbanColumn,
  kanbanColumnsOf,
  leastKanbanColumn,
  type Density,
  type Id,
  type ObjectOf,
  type Rect,
} from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize, lineHeightOf } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import type { KindView, LineSurroundings } from './kind-view.ts';
import { roundedPath } from './paths.ts';

interface Measures {
  readonly radius: number;
  readonly columnRadius: number;
  /** Sizes of the letters. */
  readonly title: number;
  readonly columnTitle: number;
}
const MEASURES: Readonly<Record<Density, Measures>> = {
  compact: { radius: 12, columnRadius: 8, title: 20, columnTitle: 16 },
  regular: { radius: 24, columnRadius: 12, title: 36, columnTitle: 26 },
};

type Kanban = ObjectOf<'kanban'>;

export interface KanbanLayout {
  /** The first one comes first, wherever it stands. */
  readonly columns: readonly { readonly id: Id; readonly x: number; readonly width: number }[];
  /** Where the columns begin, below the title of the board. */
  readonly top: number;
  /** Where the cards begin, below the titles of the columns. */
  readonly cards: number;
  readonly width: number;
}

export function kanbanLayoutOf(
  { props }: Kanban,
  { sizeOf, direction = 'ltr' }: LineSurroundings,
): KanbanLayout {
  const { gap } = kanbanColumn[props.density];
  const { title, columnTitle } = MEASURES[props.density];
  let x = gap;
  const placed = fromTheLeft(kanbanColumnsOf(props), direction).map(({ id, value }) => {
    const column = { id, x, width: value.width };
    x += value.width + gap;
    return column;
  });
  const columns = fromTheLeft(placed, direction);
  const top = gap + Math.max(lineHeightOf(title), sizeOf('text').height) + gap;
  const titles = columns.map(({ id }) => sizeOf(columnTitleField(id)).height);
  const cards = top + gap + Math.max(lineHeightOf(columnTitle), ...titles) + gap;
  // Everybody can delete a column, even the last one.
  return { columns, top, cards, width: Math.max(leastKanbanColumn + 2 * gap, x) };
}

/** Cards of a column that is gone stand in the first one. */
function columnOfCard(
  { props: { slot } }: ObjectOf<'card'>,
  columns: readonly { readonly id: Id }[],
): Id | undefined {
  return columns.some(({ id }) => id === slot?.column) ? slot?.column : columns[0]?.id;
}

/** How wide a column has to be for its title and its cards, 0 if there is no text. */
export function widthForColumn(
  kanban: Kanban,
  column: Id,
  cards: readonly ObjectOf<'card'>[],
  { title, card }: { readonly title: number; readonly card: (card: ObjectOf<'card'>) => number },
): number {
  const columns = kanbanColumnsOf(kanban.props);
  const own = cards.filter((each) => columnOfCard(each, columns) === column);
  const widest = Math.max(title, ...own.map(card));
  return widest === 0 ? 0 : Math.ceil(widest + 2 * kanbanColumn[kanban.props.density].gap);
}

export const kanbanView: KindView<'kanban'> = {
  textBox(kanban, field, ...[, surroundings]) {
    const { columns, top, width } = kanbanLayoutOf(kanban, surroundings);
    const { gap } = kanbanColumn[kanban.props.density];
    const { title, columnTitle } = MEASURES[kanban.props.density];
    const usual = { scale: 1, height: null, align: 'start', color: 'ink', growsTo: null } as const;
    if (field === 'text') {
      const attempts = fixedSize(title);
      return { ...usual, x: gap, y: gap, width: Math.max(1, width - 2 * gap), attempts };
    }
    const column = columns.find(({ id }) => columnTitleField(id) === field);
    return {
      ...usual,
      x: (column?.x ?? 0) + gap,
      y: top + gap,
      width: Math.max(1, (column?.width ?? 0) - 2 * gap),
      attempts: fixedSize(columnTitle),
    };
  },

  measure(kanban, sizeOf) {
    const { cards, width } = kanbanLayoutOf(kanban, { sizeOf });
    const { gap } = kanbanColumn[kanban.props.density];
    return { width, height: Math.max(kanban.props.height, cards + 2 * gap) };
  },

  draw(kanban, context) {
    const { columns, top, width } = kanbanLayoutOf(kanban, context);
    const { height } = context;
    const { gap } = kanbanColumn[kanban.props.density];
    const { radius, columnRadius } = MEASURES[kanban.props.density];
    const fields = ['text', ...columns.map(({ id }) => columnTitleField(id))];
    return [
      {
        type: 'path',
        path: roundedPath({ x: 0, y: 0, width, height }, radius),
        fill: 'sunken',
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      ...columns.map(({ x, width: own }): DrawItem => {
        const rect = { x, y: top, width: own, height: height - top - gap };
        return {
          type: 'path',
          path: roundedPath(rect, columnRadius),
          fill: 'hover',
          stroke: null,
        };
      }),
      ...fields.flatMap((field): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const { x, y, color } = kanbanView.textBox(kanban, field, context.way, context);
        return [{ type: 'text', text, color, x, y, scale: 1 }];
      }),
    ];
  },

  hit(kanban, point, tolerance, placement) {
    const { height } = placement;
    const { columns, top, cards, width } = kanbanLayoutOf(kanban, placement);
    if (!contains(grow({ x: 0, y: 0, width, height }, tolerance), point)) return null;
    if (point.y < top) return { type: 'body', field: 'text' };
    const column = columns.find(({ x, width: own }) => point.x >= x && point.x < x + own);
    if (column === undefined || point.y >= cards) return { type: 'body' };
    return { type: 'body', field: columnTitleField(column.id) };
  },

  opacity: () => 1,
};

export interface CardPlaces {
  /** On the board. The height is that of the card at the width of its column. */
  readonly rects: ReadonlyMap<Id, Rect>;
  /** Of the whole kanban, so that every card has room. */
  readonly height: number;
}

/** Stacks the cards in their columns. Cards of a column that is gone stand in the first one. */
export function placesOfCards(
  kanban: Kanban,
  cards: readonly ObjectOf<'card'>[],
  surroundings: LineSurroundings,
  heightAt: (card: ObjectOf<'card'>, width: number) => number,
): CardPlaces {
  const { columns, cards: top, width } = kanbanLayoutOf(kanban, surroundings);
  const { gap } = kanbanColumn[kanban.props.density];
  const byColumn = Map.groupBy(cards, (card) => columnOfCard(card, columns));
  const rects = new Map<Id, Rect>();
  let lowest = top;
  for (const column of columns.length === 0 ? [{ id: undefined, x: 0, width }] : columns) {
    let y = top;
    for (const card of (byColumn.get(column.id) ?? []).toSorted(compareSlots)) {
      const inner = Math.max(1, column.width - 2 * gap);
      const height = heightAt(card, inner);
      const place = { x: kanban.props.x + column.x + gap, y: kanban.props.y + y };
      rects.set(card.id, { ...place, width: inner, height });
      y += height + gap;
    }
    lowest = Math.max(lowest, y);
  }
  return { rects, height: lowest + gap };
}

/** The id decides between equal ranks, so that everybody sees the same order. */
export function compareSlots(a: ObjectOf<'card'>, b: ObjectOf<'card'>): number {
  const [first, second] = [a.props.slot?.rank ?? '', b.props.slot?.rank ?? ''];
  if (first !== second) return first < second ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
