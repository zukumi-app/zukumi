import { expect, it } from 'vitest';
import type { CellLooks } from './kinds/table-looks.ts';
import type { TableColumn, TableRow } from './kinds/table.ts';
import { limits } from './limits.ts';
import type { Operation } from './operations.ts';
import { createKindOf, testId } from './test-support/factories.ts';
import { together } from './test-support/together.ts';

const [table, row, left, right] = [testId(4), testId(5), testId(2), testId(3)];
const looks = `looks/${row}`;
const leftColumn = `columns/${left}`;
const height = { rank: 'V00000', height: 48 };
const width = { rank: 'V00000', width: 90 };
const [huge, large, small] = [{ fontSize: 50 }, { fontSize: 40 }, { fontSize: 12 }];

const set = (props: Record<string, unknown>): Operation => ({ op: 'set', object: table, props });

function shared(cells: CellLooks): ReturnType<typeof together> {
  const columns: Record<`columns/${string}`, TableColumn> = {
    [`columns/${left}`]: width,
    [`columns/${right}`]: { ...width, rank: 'W00000' },
  };
  const rows: Record<`rows/${string}`, TableRow> = { [`rows/${row}`]: height };
  const given: Record<`looks/${string}`, CellLooks> = { [`looks/${row}`]: cells };
  return together(createKindOf(table, 'table', { ...columns, ...rows, ...given }));
}

it('OBJ-08 AK7: with a removed column taken back should bring back its looks beside those of others', () => {
  const { mine, theirs, after, seen } = shared({ [left]: large });
  after(() => {
    mine.perform([set({ [leftColumn]: null, [looks]: {} })]);
  });
  after(() => {
    theirs.perform([set({ [looks]: { [right]: small } })]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toMatchObject({ [leftColumn]: width });
  expect(seen(table)?.props).toHaveProperty(looks, { [left]: large, [right]: small });
});

it('OBJ-08 AK7: with a look taken back that somebody else has replaced should keep the newer one', () => {
  const { mine, theirs, after, seen } = shared({});
  after(() => {
    mine.perform([set({ [looks]: { [left]: large } })]);
  });
  after(() => {
    theirs.perform([set({ [looks]: { [left]: small } })]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toHaveProperty(looks, { [left]: small });
});

it('OBJ-08 AK7: with a look given without a connection should keep it beside those of others', () => {
  const { mine, theirs, after, seen } = shared({});
  mine.loseConnection();
  mine.perform([set({ [looks]: { [left]: large } })]);
  after(() => {
    theirs.perform([set({ [looks]: { [right]: small } })]);
  });

  after(() => {
    mine.connect(0);
  });

  expect(seen(table)?.props).toHaveProperty(looks, { [left]: large, [right]: small });
});

it('OBJ-08 AK7: with looks for the same cell, the one given without a connection should give way', () => {
  const { mine, theirs, after, seen } = shared({});
  mine.loseConnection();
  mine.perform([set({ [looks]: { [left]: large } })]);
  after(() => {
    theirs.perform([set({ [looks]: { [left]: small } })]);
  });

  after(() => {
    mine.connect(0);
  });

  expect(seen(table)?.props).toHaveProperty(looks, { [left]: small });
});

it.each([
  ['together with another cell', { [left]: large, [right]: large }],
  ['after another cell', { [right]: large }],
])(
  'OBJ-08 AK7: with a cell changed %s without a connection should keep the look of somebody else',
  (_name, first) => {
    const { mine, theirs, after, seen } = shared({});
    mine.loseConnection();
    mine.perform([set({ [looks]: first })]);
    mine.perform([set({ [looks]: { [left]: huge, [right]: large } })]);
    after(() => {
      theirs.perform([set({ [looks]: { [left]: small } })]);
    });

    after(() => {
      mine.connect(0);
    });

    expect(seen(table)?.props).toHaveProperty(looks, { [left]: small, [right]: large });
  },
);

it('OBJ-08 AK7: with both changes in messages of their own should keep the look of somebody else', () => {
  const { mine, theirs, after, seen } = shared({});
  mine.loseConnection();
  mine.perform([set({ [looks]: { [left]: large, [right]: large } })]);
  for (let x = 1; x <= limits.transactionsPerMessage; x += 1) mine.perform([set({ x })]);
  mine.perform([set({ [looks]: { [left]: huge, [right]: large } })]);
  after(() => {
    theirs.perform([set({ [looks]: { [left]: small } })]);
  });

  after(() => {
    mine.connect(0);
  });

  expect(seen(table)?.props).toHaveProperty(looks, { [left]: small, [right]: large });
});

it('OBJ-08 AK7: with a cell changed twice without a connection should keep the last look', () => {
  const { mine, theirs, after, seen } = shared({});
  mine.loseConnection();
  mine.perform([set({ [looks]: { [left]: large } })]);
  mine.perform([set({ [looks]: { [left]: huge } })]);
  after(() => {
    theirs.perform([set({ [looks]: { [right]: small } })]);
  });

  after(() => {
    mine.connect(0);
  });

  expect(seen(table)?.props).toHaveProperty(looks, { [left]: huge, [right]: small });
});

it('OBJ-08 AK7: with the row removed meanwhile should not leave a look without a row', () => {
  const { mine, theirs, after, seen } = shared({ [right]: small });
  mine.loseConnection();
  mine.perform([set({ [looks]: { [left]: large, [right]: small } })]);
  after(() => {
    theirs.perform([set({ [`rows/${row}`]: null, [looks]: null })]);
  });

  after(() => {
    mine.connect(0);
  });

  expect(seen(table)?.props).toHaveProperty(looks, null);
});

it('OBJ-08 AK7: with a look in every cell of the largest table should still remove a column', () => {
  const ids = (count: number, from: number): string[] =>
    Array.from({ length: count }, (_, index) => testId(from + index));
  const [columns, rows] = [ids(30, 100), ids(100, 200)];
  const [first = '', ...others] = columns;
  const look: CellLooks[string] = {
    fontSize: 40,
    marks: [
      ...([{ type: 'bold' }, { type: 'italic' }, { type: 'underline' }] as const),
      ...([{ type: 'strike' }, { type: 'color', attrs: { color: 'violet' } }] as const),
    ],
  };
  const looksOf = (names: readonly string[]): Record<`looks/${string}`, CellLooks> =>
    Object.fromEntries(
      rows.map((id) => [`looks/${id}`, Object.fromEntries(names.map((name) => [name, look]))]),
    );
  const { mine, after, seen } = together(
    createKindOf(table, 'table', {
      ...Object.fromEntries(columns.map((id) => [`columns/${id}`, width])),
      ...Object.fromEntries(rows.map((id) => [`rows/${id}`, height])),
      ...looksOf(columns),
    }),
  );
  const removed = { [`columns/${first}`]: null, ...looksOf(others) };

  after(() => {
    mine.perform([set(removed)]);
  });

  expect(seen(table)?.props).toMatchObject(removed);
});
