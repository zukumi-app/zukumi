import { expect, it } from 'vitest';
import type { OwnText } from './client/queue.ts';
import type { TableColumn, TableRow } from './kinds/table.ts';
import { areTextsLocked, passesLock } from './locking.ts';
import { valueOf } from './objects.ts';
import type { Operation } from './operations.ts';
import { emptyTextField, plainText } from './rich-text.ts';
import { createKindOf, noteObject, objectOf, richText, testId } from './test-support/factories.ts';
import type { Tab } from './test-support/tab.ts';
import { together } from './test-support/together.ts';
import { textUpdateFrom } from './text/index.ts';

const [table, row, column, added] = [testId(4), testId(5), testId(2), testId(7)];
const looks = `looks/${row}`;
const large = { [column]: { fontSize: 40 } };
const set = (props: Record<string, unknown>): Operation => ({ op: 'set', object: table, props });

/** A table with one cell that two people have open. */
function shared() {
  const columns: Record<`columns/${string}`, TableColumn> = {
    [`columns/${column}`]: { rank: 'V00000', width: 90 },
  };
  const rows: Record<`rows/${string}`, TableRow> = {
    [`rows/${row}`]: { rank: 'V00000', height: 48 },
  };
  const { mine, theirs, after, seen } = together(
    createKindOf(table, 'table', { ...columns, ...rows }),
  );
  const perform = (tab: Tab, props: Record<string, unknown>): void => {
    after(() => {
      tab.perform([set(props)]);
    });
  };
  const undo = (): void => {
    after(() => {
      mine.undo();
    });
  };
  const saved = (name: string): unknown => {
    const object = seen(table);
    return object === undefined ? undefined : valueOf(object, name);
  };
  return { mine, theirs, after, seen, perform, undo, saved };
}

it('OBJ-10: with a lock should leave only the texts of a table open', () => {
  expect(areTextsLocked(objectOf('table', table, { locked: true }))).toBe(false);
  expect(areTextsLocked(noteObject(testId(1), { locked: true }))).toBe(true);
  expect(areTextsLocked(noteObject(testId(1)))).toBe(false);
});

it.each([
  ['locked', true],
  [`text:cell/${row}/${column}`, true],
  [looks, true],
  ['x', false],
  ['header', false],
  ['fontSize', false],
  [`rows/${row}`, false],
  [`columns/${column}`, false],
])('OBJ-10: with a locked table and a change of %s should let it pass: %s', (property, passes) => {
  expect(passesLock({ kind: 'table' }, property)).toBe(passes);
});

it('OBJ-10, ZFL-13: with the table locked by somebody since should still take back the look of a cell', () => {
  const { mine, theirs, after, perform, undo, saved } = shared();
  perform(mine, { [looks]: large });
  perform(theirs, { locked: true });

  undo();
  expect(saved(looks)).toEqual({});
  after(() => {
    mine.redo();
  });

  expect(saved(looks)).toEqual(large);
});

it('OBJ-10, ZFL-13: with the table locked at the same moment should still take back the look of a cell', () => {
  const { mine, theirs, after, perform, saved } = shared();
  perform(mine, { [looks]: large });

  after(() => {
    theirs.perform([set({ locked: true })]);
    theirs.connection?.deliverToServer();
    mine.undo();
  });

  expect(saved(looks)).toEqual({});
  expect(saved('locked')).toBe(true);
});

it('OBJ-10, ZFL-13: with the table locked since should keep a new row with its looks', () => {
  const { mine, theirs, perform, undo, saved } = shared();
  const height = { rank: 'W00000', height: 48 };
  perform(mine, { [`rows/${added}`]: height, [`looks/${added}`]: large });
  perform(theirs, { locked: true });

  undo();

  expect(saved(`rows/${added}`)).toEqual(height);
  expect(saved(`looks/${added}`)).toEqual(large);
});

it('OBJ-10, ZFL-13: with the table locked at the same moment should keep a new column with its looks', () => {
  const { mine, theirs, after, perform, saved } = shared();
  const width = { rank: 'W00000', width: 90 };
  const both = { ...large, [added]: { fontSize: 40 } };
  perform(mine, { [looks]: large });
  perform(mine, { [`columns/${added}`]: width, [looks]: both });

  after(() => {
    theirs.perform([set({ locked: true })]);
    theirs.connection?.deliverToServer();
    mine.undo();
  });

  expect(saved(`columns/${added}`)).toEqual(width);
  expect(saved(looks)).toEqual(both);
});

it('OBJ-10: with the table locked by somebody before the text arrives should keep the text', () => {
  const { mine, theirs, after, seen } = shared();
  const field = `cell/${row}/${column}`;
  const basis = emptyTextField(table);
  const content = richText('Friday');
  const own: OwnText = { object: table, field, content };
  const update = textUpdateFrom(content, basis);

  after(() => {
    theirs.perform([set({ locked: true })]);
    theirs.connection?.deliverToServer();
    mine.submit(
      [{ op: 'text', object: table, field, generation: basis.generation, update }],
      [own],
    );
  });

  const text = seen(table)?.texts[field]?.content;
  expect(text === undefined ? null : plainText(text)).toBe('Friday');
  expect(mine.keptTexts).toEqual([]);
});
