import { describe, expect, it } from 'vitest';
import type { Id } from './base.ts';
import type { TableColumn } from './kinds/table.ts';
import { valueOf } from './objects.ts';
import type { Operation } from './operations.ts';
import { createKindOf, testId } from './test-support/factories.ts';
import type { Tab } from './test-support/tab.ts';
import { together } from './test-support/together.ts';

const table = testId(4);
const column = `columns/${testId(2)}` as const;
const created = { rank: 'V00000', width: 90 };
const moved = { ...created, rank: 'A00000' };
const widened = { ...created, width: 300 };

function sharedTable(): ReturnType<typeof together> {
  const columns: Record<typeof column, TableColumn> = { [column]: created };
  return together(createKindOf(table, 'table', columns));
}

const set = (value: Record<string, unknown> | null): Operation => ({
  op: 'set',
  object: table,
  props: { [column]: value },
});

function columnIn(view: Pick<Tab['client'], 'get'>, id: Id = table): unknown {
  const object = view.get(id);
  return object === undefined ? undefined : valueOf(object, column);
}

it('OBJ-08 AK5: with a column moved by one and widened by another at once should keep both', () => {
  const { mine, theirs, after } = sharedTable();
  after(() => {
    mine.perform([set(moved)]);
    theirs.perform([set(widened)]);
  });
  const both = { rank: 'A00000', width: 300 };
  expect(columnIn(mine.client)).toEqual(both);
  expect(columnIn(theirs.client)).toEqual(both);
});

it('OBJ-08 AK5: with a column widened by two at once should keep the later width', () => {
  const { mine, theirs, after } = sharedTable();
  after(() => {
    mine.perform([set({ ...created, width: 200 })]);
    theirs.perform([set(widened)]);
  });
  expect(columnIn(theirs.client)).toEqual(columnIn(mine.client));
  expect([{ ...created, width: 200 }, widened]).toContainEqual(columnIn(mine.client));
});

it('OBJ-08 AK5: with an own change waiting should show the change of another within it', () => {
  const { mine, theirs, after } = sharedTable();
  mine.perform([set(moved)]);
  theirs.perform([set(widened)]);
  theirs.connection?.deliverToServer();
  mine.receive();
  expect(columnIn(mine.client)).toEqual({ rank: 'A00000', width: 300 });
  after(() => undefined);
  expect(columnIn(theirs.client)).toEqual({ rank: 'A00000', width: 300 });
});

it('OBJ-08 AK5: with a move and a width of one person in a row should keep both', () => {
  const { mine, theirs, after } = sharedTable();
  after(() => {
    mine.perform([set(moved)]);
    mine.perform([set({ ...moved, width: 200 })]);
  });
  expect(columnIn(theirs.client)).toEqual({ rank: 'A00000', width: 200 });
});

it('OBJ-08 AK5: with a move taken back should bring back the old place only', () => {
  const { mine, theirs, after } = sharedTable();
  after(() => {
    mine.perform([set(moved)]);
  });
  after(() => {
    mine.undo();
  });
  expect(columnIn(theirs.client)).toEqual(created);
});

const row = `looks/${testId(3)}` as const;
const [left, right] = [testId(2), testId(5)];
const [large, small] = [{ fontSize: 40 }, { fontSize: 12 }];
const looks = (value: Record<string, unknown>): Operation => ({
  op: 'set',
  object: table,
  props: { [row]: value },
});
const looksIn = ({ client }: Tab): unknown => {
  const object = client.get(table);
  return object === undefined ? undefined : valueOf(object, row);
};

describe('two people who change the looks of cells in one row at once', () => {
  it('OBJ-08 AK6: with the first looks of the row should keep both', () => {
    const { mine, theirs, after } = sharedTable();
    after(() => {
      mine.perform([looks({ [left]: large })]);
      theirs.perform([looks({ [right]: small })]);
    });
    expect(looksIn(mine)).toEqual({ [left]: large, [right]: small });
    expect(looksIn(theirs)).toEqual({ [left]: large, [right]: small });
  });

  it.each(['mine', 'theirs'] as const)(
    'OBJ-08 AK6: with the size and the look of one cell changed, %s first, should keep both',
    (first) => {
      const bold = { marks: [{ type: 'bold' }] };
      const { mine, theirs, after } = sharedTable();
      mine.perform([looks({ [left]: large })]);
      theirs.perform([looks({ [left]: bold })]);
      (first === 'mine' ? mine : theirs).connection?.deliverToServer();
      after(() => undefined);
      expect(looksIn(mine)).toEqual({ [left]: { ...large, ...bold } });
      expect(looksIn(theirs)).toEqual({ [left]: { ...large, ...bold } });
    },
  );

  it.each(['mine', 'theirs'] as const)(
    'OBJ-08 AK6: with the only look taken away and another given, %s first, should do both',
    (first) => {
      const { mine, theirs, after } = sharedTable();
      after(() => {
        mine.perform([looks({ [left]: large })]);
      });
      const taking = (): void => {
        mine.perform([looks({})]);
      };
      const giving = (): void => {
        theirs.perform([looks({ [left]: large, [right]: small })]);
      };
      const steps = first === 'mine' ? [taking, giving] : [giving, taking];
      for (const [at, step] of steps.entries()) {
        step();
        const tab = steps[at] === taking ? mine : theirs;
        tab.connection?.deliverToServer();
      }
      after(() => undefined);
      expect(looksIn(mine)).toEqual({ [right]: small });
      expect(looksIn(theirs)).toEqual({ [right]: small });
    },
  );
});
