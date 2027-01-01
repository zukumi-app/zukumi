import { expect, it } from 'vitest';
import type { TableColumn, TableRow } from './kinds/table.ts';
import { valueOf } from './objects.ts';
import type { Operation } from './operations.ts';
import { createKindOf, testId } from './test-support/factories.ts';
import type { Tab } from './test-support/tab.ts';
import { together } from './test-support/together.ts';

const [table, row, left, right] = [testId(4), testId(5), testId(2), testId(3)];
const looks = `looks/${row}`;
const [huge, large, small] = [{ fontSize: 50 }, { fontSize: 40 }, { fontSize: 12 }];

function give(tab: Tab, cells: Record<string, unknown>): void {
  const operation: Operation = { op: 'set', object: table, props: { [looks]: cells } };
  tab.perform([operation]);
}

/** A table with one row of two cells, and what everybody sees of their looks. */
function shared() {
  const width = { rank: 'V00000', width: 90 };
  const columns: Record<`columns/${string}`, TableColumn> = {
    [`columns/${left}`]: width,
    [`columns/${right}`]: { ...width, rank: 'W00000' },
  };
  const rows: Record<`rows/${string}`, TableRow> = {
    [`rows/${row}`]: { rank: 'V00000', height: 48 },
  };
  const { mine, theirs, after, seen } = together(
    createKindOf(table, 'table', { ...columns, ...rows }),
  );
  const saved = (): unknown => {
    const object = seen(table);
    return object === undefined ? undefined : valueOf(object, looks);
  };
  const connect = (): void => {
    after(() => {
      mine.connect(0);
    });
  };
  const undo = (): void => {
    after(() => {
      mine.undo();
    });
  };
  const redo = (): void => {
    after(() => {
      mine.redo();
    });
  };
  return { mine, theirs, after, saved, connect, undo, redo };
}

it('OBJ-08 AK7: with an own look repeated should keep one that somebody else had given before it arrived', () => {
  const { mine, theirs, after, saved, connect, undo, redo } = shared();
  mine.loseConnection();
  give(mine, { [left]: large });
  after(() => {
    give(theirs, { [right]: small });
  });
  connect();

  undo();
  expect(saved()).toEqual({ [right]: small });
  redo();

  expect(saved()).toEqual({ [left]: large, [right]: small });
});

it('OBJ-08 AK7: with an own look that never applied should leave the one of somebody else when repeating', () => {
  const { mine, theirs, after, saved, connect, undo, redo } = shared();
  mine.loseConnection();
  give(mine, { [left]: large, [right]: large });
  after(() => {
    give(theirs, { [left]: small });
  });
  connect();

  undo();
  expect(saved()).toEqual({ [left]: small });
  redo();

  expect(saved()).toEqual({ [left]: small, [right]: large });
});

it('OBJ-08 AK7: with the first look of a row taken back without a connection should take it back', () => {
  const { mine, theirs, after, saved, connect } = shared();
  after(() => {
    give(mine, { [left]: large });
  });
  mine.loseConnection();
  mine.undo();
  after(() => {
    give(theirs, { [left]: large, [right]: small });
  });

  connect();

  expect(saved()).toEqual({ [right]: small });
});

it('OBJ-08 AK7: with two looks given and taken back without a connection should keep only that of somebody else', () => {
  const { mine, theirs, after, saved, connect } = shared();
  mine.loseConnection();
  give(mine, { [left]: large });
  give(mine, { [left]: huge });
  mine.undo();
  mine.undo();
  after(() => {
    give(theirs, { [right]: small });
  });

  connect();

  expect(saved()).toEqual({ [right]: small });
});
