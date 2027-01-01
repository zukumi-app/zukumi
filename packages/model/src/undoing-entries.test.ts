import { expect, it } from 'vitest';
import type { TableColumn } from './kinds/table.ts';
import type { Operation } from './operations.ts';
import { createKindOf, testId } from './test-support/factories.ts';
import { together } from './test-support/together.ts';

const [table, column] = [testId(4), testId(2)];
const name = `columns/${column}` as const;
const before: TableColumn = { rank: 'V00000', width: 160 };
const moved = { ...before, rank: 'X00000' };

const set = (value: TableColumn): Operation => ({
  op: 'set',
  object: table,
  props: { [name]: value },
});

/** Somebody else moves a column. Before the person sees that, they make it wider. */
function widenedWhileMoved(...widths: number[]): ReturnType<typeof together> {
  const columns: Record<`columns/${string}`, TableColumn> = { [name]: before };
  const both = together(createKindOf(table, 'table', { ...columns }));
  both.after(() => {
    both.theirs.perform([set(moved)]);
    both.theirs.connection?.deliverToServer();
    for (const width of widths) both.mine.perform([set({ ...before, width })]);
  });
  return both;
}

it('ZFL-13 AK2: with a column moved by somebody else at the same time should still take back its width', () => {
  const { mine, after, seen } = widenedWhileMoved(300);
  const widened = seen(table)?.props;

  after(() => {
    mine.undo();
  });

  expect(widened).toHaveProperty([name], { ...moved, width: 300 });
  expect(seen(table)?.props).toHaveProperty([name], moved);
});

it('ZFL-13 AK2: with two own widths over a move by somebody else should take back both', () => {
  const { mine, after, seen } = widenedWhileMoved(200, 300);

  after(() => {
    mine.undo();
  });
  const once = seen(table)?.props;
  after(() => {
    mine.undo();
  });

  expect(once).toHaveProperty([name], { ...moved, width: 200 });
  expect(seen(table)?.props).toHaveProperty([name], moved);
});

it('ZFL-13 AK2: with a column moved by somebody else at the same time should repeat only its width', () => {
  const { mine, after, seen } = widenedWhileMoved(300);
  after(() => {
    mine.undo();
  });
  const narrow = seen(table)?.props;

  after(() => {
    mine.redo();
  });

  expect(narrow).toHaveProperty([name], moved);
  expect(seen(table)?.props).toHaveProperty([name], { ...moved, width: 300 });
});
