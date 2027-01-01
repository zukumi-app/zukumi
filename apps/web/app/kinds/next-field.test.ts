import { orderRun, type ObjectOf } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import type { WritingKey } from '../writing/writing-keys';
import { nextField, nextInNewLine } from './next-field';
import { linesOf, tableTemplate } from './table/table-operations';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const newId = () => id(9);

/** Rows 1 and 2, columns 3 and 4. */
function table(rows = 2, columns = 2): ObjectOf<'table'> {
  let next = 0;
  const { props } = tableTemplate({ rows, columns }, { header: true }, () => {
    next += 1;
    return id(next);
  });
  const object = boardObject('table', props);
  return object;
}
const cell = (row: number, column: number) => `cell/${id(row)}/${id(column)}`;

it.each([
  ['rows', 1, [1, 9, 2], cell(9, 3)],
  ['rows', 2, [1, 2, 9], cell(9, 3)],
  ['columns', 3, [3, 9, 4], cell(1, 9)],
  ['columns', 4, [3, 4, 9], cell(1, 9)],
] as const)(
  'OBJ-08 AK4: with %s after %i should add one line and open its first cell',
  (line, after, order, field) => {
    const before = table();

    const next = nextInNewLine(before, line, id(after), newId());

    expect(next?.field).toBe(field);
    expect(next?.operations).toHaveLength(1);
    const operation = next?.operations[0];
    if (operation?.op !== 'set') throw new Error('Expected a single change');
    const props = { ...before.props, ...operation.props };
    expect(linesOf({ props }, line)).toEqual(order.map(id));
  },
);

it.each([
  ['rows', 100, 1, 100],
  ['columns', 1, 30, 31],
] as const)(
  'OBJ-08 AK4: with all %s taken should neither add nor start writing',
  (line, rows, columns, after) => {
    const full = table(rows, columns);

    expect(nextInNewLine(full, line, id(after), id(111))).toBeNull();
  },
);

it.each<[WritingKey, string, string]>([
  ['next_right', cell(1, 3), cell(1, 4)],
  ['next_right', cell(1, 4), cell(2, 3)],
  ['previous', cell(2, 3), cell(1, 4)],
  ['next_below', cell(1, 4), cell(2, 4)],
  ['down', cell(1, 3), cell(2, 3)],
  ['up', cell(2, 4), cell(1, 4)],
  ['left', cell(1, 4), cell(1, 3)],
  ['right', cell(1, 3), cell(1, 4)],
])('OBJ-08 AK2: with %s in a cell should go on in the right one', (key, from, to) => {
  expect(nextField(table(), from, key, newId)).toEqual({ field: to, operations: [] });
});

it('OBJ-08 AK2, OBJ-10: with Tab in a locked table should go through its cells and add no row', () => {
  const locked = { ...table(), props: { ...table().props, locked: true } };

  expect(nextField(locked, cell(1, 4), 'next_right', newId)?.field).toBe(cell(2, 3));
  expect(nextField(locked, cell(2, 4), 'next_right', newId)).toBeNull();
});

it('OBJ-08 AK2: with Tab in the last cell should add a row and go on there', () => {
  const next = nextField(table(), cell(2, 4), 'next_right', newId);

  expect(next?.field).toBe(cell(9, 3));
  expect(next?.operations).toMatchObject([{ op: 'set', props: { [`rows/${id(9)}`]: {} } }]);
});

it.each<[WritingKey, string]>([
  ['previous', cell(1, 3)],
  ['up', cell(1, 3)],
  ['right', cell(1, 4)],
  ['next_below', cell(2, 3)],
  ['leave', cell(1, 3)],
])('OBJ-08 AK2: with %s at the end of the table should lead nowhere', (key, from) => {
  expect(nextField(table(), from, key, newId)).toBeNull();
});

it('OBJ-09: with Tab in the title of a card should go on in its description', () => {
  const card = boardObject('card');

  expect(nextField(card, 'text', 'next_right', newId)?.field).toBe('description');
  expect(nextField(card, 'description', 'next_right', newId)).toBeNull();
  expect(nextField(card, 'description', 'previous', newId)?.field).toBe('text');
});

it('OBJ-10 AK1: with Tab on a kanban board should go through its titles', () => {
  const [first = '', second = ''] = orderRun(null, null, 2);
  const kanban = boardObject('kanban', {
    [`columns/${id(1)}`]: { rank: first, width: 264 },
    [`columns/${id(2)}`]: { rank: second, width: 264 },
  });

  expect(nextField(kanban, 'text', 'next_right', newId)?.field).toBe(`title/${id(1)}`);
  expect(nextField(kanban, `title/${id(1)}`, 'next_right', newId)?.field).toBe(`title/${id(2)}`);
});

it('OBJ-13 AK1: with Tab in swimlanes should go through their titles', () => {
  const [first = '', second = ''] = orderRun(null, null, 2);
  const lanes = boardObject('lanes', {
    [`lanes/${id(1)}`]: { rank: first, size: 200 },
    [`lanes/${id(2)}`]: { rank: second, size: 200 },
  });

  expect(nextField(lanes, `title/${id(1)}`, 'next_right', newId)?.field).toBe(`title/${id(2)}`);
});

it('with a note should leave the way to the board', () => {
  expect(nextField(boardObject('note'), 'text', 'next_right', newId)).toBeNull();
});
