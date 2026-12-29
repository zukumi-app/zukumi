import type { ObjectTemplate } from '@zukumi/engine';
import {
  kanbanColumn,
  kanbanColumnsOf,
  kinds,
  leastKanbanColumn,
  orderBetween,
  orderRun,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import { highestOrder } from '../../connection/adoption';
import { rankBehind, rankMoved, type Entry } from '../ranks';

type Kanban = ObjectOf<'kanban'>;
type Card = ObjectOf<'card'>;

/** What the kanban tool creates: empty columns, named afterwards. */
export function kanbanTemplate(columns: readonly Id[]): ObjectTemplate<'kanban'> {
  const ranks = orderRun(null, null, columns.length);
  const entries = columns.map(
    (id, index) =>
      [`columns/${id}`, { rank: ranks[index] ?? '', width: kanbanColumn.regular.width }] as const,
  );
  return { kind: 'kanban', props: { ...kinds.kanban.defaults(), ...Object.fromEntries(entries) } };
}

export function insertColumn(kanban: Kanban, after: Id | null, id: Id): Operation | null {
  const columns = kanbanColumnsOf(kanban.props);
  if (columns.length >= (kinds.kanban.collections['columns']?.most ?? 0)) return null;
  const rank = rankBehind(columns, after);
  const { width } = kanbanColumn[kanban.props.density];
  return change(kanban, { [`columns/${id}`]: { rank, width } });
}

export function moveColumn(kanban: Kanban, id: Id, by: -1 | 1): Operation | null {
  const rank = rankMoved(kanbanColumnsOf(kanban.props), id, by);
  const column = kanban.props[`columns/${id}`];
  if (rank === null || column === undefined || column === null) return null;
  return change(kanban, { [`columns/${id}`]: { ...column, rank } });
}

export function resizeColumn(kanban: Kanban, id: Id, size: number): Operation | null {
  const column = kanban.props[`columns/${id}`];
  if (column === undefined || column === null) return null;
  const width = Math.max(leastKanbanColumn, Math.round(size));
  return change(kanban, { [`columns/${id}`]: { ...column, width } });
}

/** Its cards go to the column before it, or the first one that is left. The last column stays. */
export function removeColumn(kanban: Kanban, id: Id, view: DocumentView): Operation[] {
  const columns = kanbanColumnsOf(kanban.props);
  const index = columns.findIndex((column) => column.id === id);
  const target = columns[index - 1] ?? columns[index + 1];
  if (index < 0 || target === undefined) return [];
  const last = cardsIn(kanban, target.id, view).at(-1)?.value.rank ?? null;
  const cards = cardsIn(kanban, id, view);
  const ranks = orderRun(last, null, cards.length);
  const moves = cards.map(({ id: object }, at): Operation => {
    const slot = { column: target.id, rank: ranks[at] ?? '' };
    return { op: 'set', object, props: { slot } };
  });
  return [...moves, change(kanban, { [`columns/${id}`]: null })];
}

/** Cards of a column from top to bottom. Cards of an unknown column stand in the first one. */
export function cardsIn(kanban: Kanban, column: Id, view: DocumentView): Entry[] {
  const columns = kanbanColumnsOf(kanban.props).map(({ id }) => id);
  const cards: Entry[] = [];
  for (const id of view.ids()) {
    const card = view.get(id);
    if (card?.kind !== 'card' || card.props.parent !== kanban.id) continue;
    const { slot, order } = card.props;
    const isKnown = slot !== null && columns.includes(slot.column);
    if ((isKnown ? slot.column : columns[0]) === column) {
      cards.push({ id, value: { rank: slot?.rank ?? order } });
    }
  }
  return cards.toSorted((a, b) => compareRanked(a, b));
}

/** The kanban board that holds a card, and the column it stands in. */
export function columnOf(
  card: Card,
  view: DocumentView,
): { readonly kanban: Kanban; readonly column: Id } | null {
  const holder: BoardObject | undefined =
    card.props.parent === null ? undefined : view.get(card.props.parent);
  if (holder?.kind !== 'kanban') return null;
  const columns = kanbanColumnsOf(holder.props).map(({ id }) => id);
  const own = card.props.slot?.column;
  const column = own !== undefined && columns.includes(own) ? own : columns[0];
  return column === undefined ? null : { kanban: holder, column };
}

/** A new card behind another one of the column, or behind all of them. */
export function addCard(
  kanban: Kanban,
  column: Id,
  object: Id,
  { view, after }: { readonly view: DocumentView; readonly after?: Id },
): CreateOperation {
  const cards = cardsIn(kanban, column, view);
  const slot = { column, rank: rankBehind(cards, after ?? cards.at(-1)?.id ?? null) };
  const { x, y, density } = kanban.props;
  const order = orderBetween(highestOrder(view), null);
  const props = { ...kinds.card.defaults(), density, x, y, order, parent: kanban.id, slot };
  return { op: 'create', object, kind: 'card', props };
}

/** Puts a card at the end of a column. */
export function toColumn(card: Id, kanban: Kanban, column: Id, view: DocumentView): Operation {
  const cards = cardsIn(kanban, column, view).filter(({ id }) => id !== card);
  const rank = rankBehind(cards, cards.at(-1)?.id ?? null);
  return { op: 'set', object: card, props: { parent: kanban.id, slot: { column, rank } } };
}

/** Exchanges the place with the card above or below. */
export function shiftCard(card: Card, by: -1 | 1, view: DocumentView): Operation | null {
  const place = columnOf(card, view);
  if (place === null) return null;
  const rank = rankMoved(cardsIn(place.kanban, place.column, view), card.id, by);
  if (rank === null) return null;
  return { op: 'set', object: card.id, props: { slot: { column: place.column, rank } } };
}

function change({ id: object }: Kanban, props: Record<string, unknown>): Operation {
  return { op: 'set', object, props };
}

function compareRanked(a: Ranked, b: Ranked): number {
  const byRank = compare(a.value.rank, b.value.rank);
  return byRank === 0 ? compare(a.id, b.id) : byRank;
}

interface Ranked {
  id: string;
  value: { rank: string };
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
