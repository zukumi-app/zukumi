import {
  kanbanColumnsOf,
  kinds,
  leastKanbanColumn,
  type BoardObject,
  type DocumentView,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../../board/test-support';
import {
  addCard,
  cardsIn,
  columnOf,
  insertColumn,
  kanbanTemplate,
  moveColumn,
  removeColumn,
  resizeColumn,
  shiftCard,
  toColumn,
} from './kanban-operations';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [todo, doing, done] = [id(1), id(2), id(3)];
const kanban = boardObject('kanban', kanbanTemplate([todo, doing, done]).props, {
  id: id(10),
}) as unknown as ObjectOf<'kanban'>;

function card(number: number, column: string, rank: string): ObjectOf<'card'> {
  const props = { parent: kanban.id, slot: { column, rank } };
  return boardObject('card', props, { id: id(number) }) as unknown as ObjectOf<'card'>;
}
const [first, second, third] = [
  card(21, todo, 'V00001'),
  card(22, todo, 'V00002'),
  card(23, doing, 'V00001'),
];
const cards = [first, second, third] as unknown as BoardObject[];

function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (key) => byId.get(key), ids: () => byId.keys() };
}
const board = kanban as unknown as BoardObject;
const view = viewOf(board, ...cards);

/** The board after the operations. */
function after(...operations: (Operation | null)[]): DocumentView {
  const objects = new Map([board, ...cards].map((object) => [object.id, object]));
  for (const operation of operations) {
    const object = operation === null ? undefined : objects.get(operation.object);
    if (operation?.op !== 'set' || object === undefined) throw new Error('Nothing has changed');
    const props = { ...object.props, ...operation.props };
    objects.set(object.id, { ...object, props } as BoardObject);
  }
  return viewOf(...objects.values());
}
function columnsIn(changed: DocumentView): string[] {
  const object = changed.get(kanban.id);
  return object?.kind === 'kanban' ? kanbanColumnsOf(object.props).map((column) => column.id) : [];
}
const idsIn = (column: string, changed: DocumentView) =>
  cardsIn(kanban, column, changed).map((entry) => entry.id);

it('OBJ-10 AK1: with a new board should have valid columns in order', () => {
  expect(kinds.kanban.schema.safeParse(kanban.props).success).toBe(true);
  expect(columnsIn(view)).toEqual([todo, doing, done]);
});

it('OBJ-10 AK1: with a column inserted should stand behind the chosen one', () => {
  expect(columnsIn(after(insertColumn(kanban, todo, id(4))))).toEqual([todo, id(4), doing, done]);
});

it('OBJ-10 AK1: with a column moved should change places with its neighbour', () => {
  expect(columnsIn(after(moveColumn(kanban, done, -1)))).toEqual([todo, done, doing]);
  expect(moveColumn(kanban, done, 1)).toBeNull();
});

it.each([
  [300.4, 300],
  [20, leastKanbanColumn],
])('OBJ-10 AK5: with %d as the width should keep the place and set %d', (width, expected) => {
  const changed = after(resizeColumn(kanban, doing, width)).get(kanban.id);

  expect(changed?.props).toMatchObject({
    [`columns/${doing}`]: { ...kanban.props[`columns/${doing}`], width: expected },
  });
});

it('OBJ-10 AK1: with a column removed should keep its cards in the one before', () => {
  const changed = after(...removeColumn(kanban, doing, view));

  expect(columnsIn(changed)).toEqual([todo, done]);
  expect(idsIn(todo, changed)).toEqual([first.id, second.id, third.id]);
});

it('OBJ-10 AK1: with a single column left should not remove it', () => {
  const small = { ...kanban, props: kanbanTemplate([todo]).props } as typeof kanban;

  expect(removeColumn(small, todo, view)).toEqual([]);
});

it('OBJ-10 AK2: with a card moved to another column should only change the card', () => {
  const operation = toColumn(first.id, kanban, doing, view);

  const changed = after(operation);

  expect(operation).toMatchObject({ op: 'set', object: first.id });
  expect(idsIn(doing, changed)).toEqual([third.id, first.id]);
  expect(idsIn(todo, changed)).toEqual([second.id]);
});

it('OBJ-10 AK1: with a card moved down should change places with the next one', () => {
  expect(idsIn(todo, after(shiftCard(first, 1, view)))).toEqual([second.id, first.id]);
  expect(shiftCard(second, 1, view)).toBeNull();
});

it('OBJ-10 AK1: with the column of a card gone should show it in the first one', () => {
  const lost = card(24, id(99), 'V00005');

  const place = columnOf(lost, view);

  expect(place?.column).toBe(todo);
});

it.each([
  ['at the end', undefined, [first.id, second.id, id(30)]],
  ['behind the first one', first.id, [first.id, id(30), second.id]],
])('OBJ-10 AK4: with a card added %s should stand there', (_place, behind, expected) => {
  const creation = addCard(kanban, todo, id(30), view, behind);

  const added = boardObject('card', creation.props as object, { id: id(30) });
  expect(idsIn(todo, viewOf(board, ...cards, added))).toEqual(expected);
});

it('OBJ-10: with a card outside of a board should have no column', () => {
  const free = boardObject('card') as unknown as ObjectOf<'card'>;

  expect(columnOf(free, view)).toBeNull();
  expect(shiftCard(free, 1, view)).toBeNull();
});
