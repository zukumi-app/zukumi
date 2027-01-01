import { kinds, type ObjectOf, type Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../../board/test-support';
import {
  evenSizes,
  hasRoomFor,
  insertLine,
  linesOf,
  moveLine,
  removeLine,
  resizeLine,
  sizeOf,
  tableTemplate,
} from './table-operations';

type Table = ObjectOf<'table'>;

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

/** Rows have the ids from 1 on, columns those after them. */
function table(rows = 3, columns = 2): Table {
  let next = 0;
  const { props } = tableTemplate({ rows, columns }, { header: true }, () => {
    next += 1;
    return id(next);
  });
  return boardObject('table', props);
}

function applied(before: Table, operation: Operation | null): Table {
  if (operation?.op !== 'set') throw new Error('Nothing has changed');
  return { ...before, props: { ...before.props, ...operation.props } };
}

it('OBJ-08 AK1: with a new table should be valid and have its rows and columns in order', () => {
  const created = table();

  expect(kinds.table.schema.safeParse(created.props).success).toBe(true);
  expect(linesOf(created, 'rows')).toEqual([id(1), id(2), id(3)]);
  expect(linesOf(created, 'columns')).toEqual([id(4), id(5)]);
});

it('OBJ-08 AK1: with a row inserted should lie behind the chosen one', () => {
  const before = table();

  const after = applied(before, insertLine(before, 'rows', id(1), id(9)));

  expect(linesOf(after, 'rows')).toEqual([id(1), id(9), id(2), id(3)]);
});

it('OBJ-08 AK1: with a column inserted before the first should become the first', () => {
  const before = table();

  const after = applied(before, insertLine(before, 'columns', null, id(9)));

  expect(linesOf(after, 'columns')).toEqual([id(9), id(4), id(5)]);
});

it('OBJ-08 AK1: with all columns taken should not insert another one', () => {
  const full = table(1, 30);

  expect(hasRoomFor(full, 'columns')).toBe(false);
  expect(insertLine(full, 'columns', null, id(99))).toBeNull();
});

it('OBJ-08 AK1: with a row removed should keep the others', () => {
  const before = table();

  const after = applied(before, removeLine(before, 'rows', id(2)));

  expect(linesOf(after, 'rows')).toEqual([id(1), id(3)]);
});

it('OBJ-08 AK1: with a single row left should not remove it', () => {
  expect(removeLine(table(1), 'rows', id(1))).toBeNull();
});

it.each([
  [1, 1, [2, 1, 3]],
  [2, 1, [1, 3, 2]],
  [2, -1, [2, 1, 3]],
  [3, -1, [1, 3, 2]],
] as const)('OBJ-08 AK1: with row %d moved by %d should change places', (row, by, order) => {
  const before = table();

  const after = applied(before, moveLine(before, 'rows', id(row), by));

  expect(linesOf(after, 'rows')).toEqual(order.map(id));
});

it('OBJ-08 AK1: with the first row should not move further up', () => {
  expect(moveLine(table(), 'rows', id(1), -1)).toBeNull();
});

it('OBJ-08 AK1: with a column made wider should keep its place', () => {
  const before = table();

  const after = applied(before, resizeLine(before, 'columns', id(4), 250.4));
  const smaller = applied(before, resizeLine(before, 'columns', id(4), 3));

  expect(sizeOf(after, 'columns', id(4))).toBe(250);
  expect(sizeOf(smaller, 'columns', id(4))).toBe(48);
  expect(linesOf(after, 'columns')).toEqual([id(4), id(5)]);
});

it('OBJ-08 AK1: with a column removed should keep the others', () => {
  const before = table(2, 3);

  const after = applied(before, removeLine(before, 'columns', id(4)));

  expect(linesOf(after, 'columns')).toEqual([id(3), id(5)]);
  expect(linesOf(after, 'rows')).toEqual([id(1), id(2)]);
});

it.each([
  [3, 1, [4, 3, 5]],
  [5, -1, [3, 5, 4]],
] as const)('OBJ-08 AK1: with column %d moved by %d should change places', (column, by, order) => {
  const before = table(2, 3);

  const after = applied(before, moveLine(before, 'columns', id(column), by));

  expect(linesOf(after, 'columns')).toEqual(order.map(id));
});

it('OBJ-08 AK1: with a row made higher should keep its place and the height of the others', () => {
  const before = table();
  const usual = sizeOf(before, 'rows', id(1));

  const after = applied(before, resizeLine(before, 'rows', id(2), 120));

  expect(linesOf(after, 'rows').map((row) => sizeOf(after, 'rows', row))).toEqual([
    usual,
    120,
    usual,
  ]);
});

it.each([
  ['compact', { width: 160 }, { height: 48 }],
  ['regular', { width: 220 }, { height: 64 }],
] as const)('OBJ-08: with a %s table should add lines that suit it', (density, column, row) => {
  const { props } = table();
  const before = boardObject('table', { ...props, density });

  const [across, down] = [
    insertLine(before, 'columns', null, id(9)),
    insertLine(before, 'rows', null, id(9)),
  ];

  expect(across).toMatchObject({ props: { [`columns/${id(9)}`]: column } });
  expect(down).toMatchObject({ props: { [`rows/${id(9)}`]: row } });
});

it('OBJ-08 AK6: with one size for all cells should keep the rest of their looks', () => {
  const before = table();
  const marks = [{ type: 'bold' as const }];
  const looks = {
    [`looks/${id(2)}`]: { [id(4)]: { fontSize: 40, marks }, [id(5)]: { fontSize: 14 } },
  };
  const styled: Table = { ...before, props: { ...before.props, ...looks } };

  const after = applied(styled, evenSizes(styled));

  expect(after.props[`looks/${id(2)}`]).toEqual({ [id(4)]: { marks } });
  expect(evenSizes(after)).toBeNull();
});

it('OBJ-08 AK7: with a row inserted, moved and removed should let its look follow', () => {
  const before = table();
  const look = { [id(4)]: { fontSize: 40 } };
  const styled: Table = { ...before, props: { ...before.props, [`looks/${id(2)}`]: look } };

  const longer = applied(styled, insertLine(styled, 'rows', id(2), id(9)));
  const moved = applied(longer, moveLine(longer, 'rows', id(9), 1));
  const shorter = applied(moved, removeLine(moved, 'rows', id(2)));

  expect(moved.props[`looks/${id(9)}`]).toEqual(look);
  expect(shorter.props).toMatchObject({ [`looks/${id(9)}`]: look, [`looks/${id(2)}`]: null });
});
