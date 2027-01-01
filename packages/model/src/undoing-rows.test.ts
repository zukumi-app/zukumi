import { expect, it } from 'vitest';
import type { TableColumn, TableRow } from './kinds/table.ts';
import type { Operation } from './operations.ts';
import { emptyTextField, plainText, type TextField } from './rich-text.ts';
import type { BoardObject } from './objects.ts';
import type { OwnText } from './client/queue.ts';
import { createKindOf, richText, testId } from './test-support/factories.ts';
import type { Tab } from './test-support/tab.ts';
import { together } from './test-support/together.ts';
import { textUpdateFrom } from './text/index.ts';

const [table, row, column, otherRow] = [testId(4), testId(5), testId(2), testId(7)];
const cell = `cell/${row}/${column}`;
const otherCell = `cell/${otherRow}/${column}`;
const height = { rank: 'V00000', height: 48 };
const width = { rank: 'V00000', width: 90 };
const row1 = `rows/${row}`;
const withColumn: Record<`columns/${string}`, TableColumn> = { [`columns/${column}`]: width };
const withRow: Record<`rows/${string}`, TableRow> = { [row1]: height };
const otherRowAlone: Record<`rows/${string}`, TableRow> = {
  [`rows/${otherRow}`]: { ...height, rank: 'W00000' },
};
const withOtherRow = { ...withColumn, ...otherRowAlone };

const set = (props: Record<string, unknown>): Operation => ({ op: 'set', object: table, props });
const wordsOf = (object: BoardObject | undefined, field = cell): string | null => {
  const content = object?.texts[field]?.content;
  return content === undefined ? null : plainText(content);
};

/** Goes on from what stands in the cell, as an editor does. */
function write(tab: Tab, words: string, field = cell, object = table): void {
  const basis: TextField = tab.client.get(object)?.texts[field] ?? emptyTextField(object);
  const content = richText(words);
  const update = textUpdateFrom(content, basis);
  const own: OwnText = { object, field, content };
  tab.submit([{ op: 'text', object, field, generation: basis.generation, update }], [own]);
}

it('ZFL-13 AK2: with own words added to those of somebody else should keep the new row', () => {
  const { mine, theirs, after, seen } = together(createKindOf(table, 'table', withColumn));
  after(() => {
    mine.perform([set({ [row1]: height })]);
  });
  after(() => {
    write(theirs, 'Friday');
  });
  after(() => {
    write(mine, 'Friday!');
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toHaveProperty(row1, height);
  expect(wordsOf(seen(table))).toContain('Friday');
});

it('ZFL-13 AK2: with own words added to a cell in a new column should keep the column', () => {
  const { mine, theirs, after, seen } = together(createKindOf(table, 'table', withRow));
  after(() => {
    mine.perform([set(withColumn)]);
  });
  after(() => {
    write(theirs, 'Friday');
  });
  after(() => {
    write(mine, 'Friday!');
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toMatchObject(withColumn);
});

it('ZFL-13 AK2: with own words added without a connection should keep the new row', () => {
  const { mine, theirs, after, seen } = together(createKindOf(table, 'table', withColumn));
  after(() => {
    mine.perform([set({ [row1]: height })]);
  });
  after(() => {
    write(theirs, 'Friday');
  });
  mine.loseConnection();
  write(mine, 'Friday!');
  mine.undo();

  after(() => {
    mine.connect(0);
  });

  expect(wordsOf(seen(table))).toContain('Friday');
});

it('ZFL-13 AK2: with words of somebody else nobody has seen yet should keep the new row', () => {
  const { mine, theirs, after, seen } = together(createKindOf(table, 'table', withColumn));
  after(() => {
    mine.perform([set({ [row1]: height })]);
  });
  mine.loseConnection();
  after(() => {
    write(theirs, 'Friday');
  });
  write(mine, 'Mine');
  mine.undo();

  after(() => {
    mine.connect(0);
  });

  expect(wordsOf(seen(table))).toContain('Friday');
});

it('ZFL-13 AK1: with only own words and somebody writing in another row should take the new one back', () => {
  const { mine, theirs, after, seen } = together(createKindOf(table, 'table', withOtherRow));
  after(() => {
    mine.perform([set({ [row1]: height })]);
  });
  after(() => {
    write(mine, 'Mine');
  });
  after(() => {
    write(theirs, 'Theirs', otherCell);
  });
  after(() => {
    write(mine, 'Mine too');
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toHaveProperty(row1, null);
  expect(wordsOf(seen(table), otherCell)).toBe('Theirs');
});

it('ZFL-13 AK1: with a row made, filled and taken back without a connection should be gone', () => {
  const { mine, after, seen } = together(createKindOf(table, 'table', withColumn));
  mine.loseConnection();
  mine.perform([set({ [row1]: height })]);
  write(mine, 'Mine');
  mine.undo();

  after(() => {
    mine.connect(0);
  });

  expect(seen(table)?.props).toHaveProperty(row1, null);
});

it('OBJ-08 AK1: with a removed row taken back without a connection should show its text at once', () => {
  const { mine, after, seen } = together(
    createKindOf(table, 'table', { ...withColumn, ...withRow }),
  );
  after(() => {
    write(mine, 'Content');
  });
  mine.loseConnection();
  mine.perform([set({ [row1]: null })]);
  expect(wordsOf(mine.client.get(table))).toBeNull();

  mine.undo();

  expect(wordsOf(mine.client.get(table))).toBe('Content');
  after(() => {
    mine.connect(0);
  });
  expect(wordsOf(seen(table))).toBe('Content');
});

it('OBJ-08 AK7: with the look of a row taken back should keep what somebody else has written in it', () => {
  const props = { ...withColumn, ...withRow };
  const { mine, theirs, after, seen } = together(createKindOf(table, 'table', props));
  after(() => {
    mine.perform([set({ [`looks/${row}`]: { [column]: { fontSize: 40 } } })]);
  });
  after(() => {
    write(theirs, 'Friday');
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toHaveProperty(`looks/${row}`, {});
  expect(wordsOf(seen(table))).toBe('Friday');
});

it('OBJ-08 AK7: with a row removed and brought back should bring back its look and its texts', () => {
  const look = { [`looks/${row}`]: { [column]: { fontSize: 40 } } };
  const props = { ...withOtherRow, ...withRow, ...look };
  const { mine, after, seen } = together(createKindOf(table, 'table', props));
  after(() => {
    write(mine, 'Friday');
  });
  after(() => {
    mine.perform([set({ [row1]: null, [`looks/${row}`]: null })]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toMatchObject({ [row1]: height, ...look });
  expect(wordsOf(seen(table))).toBe('Friday');
});

it.each(['undo', 'redo'] as const)(
  'ZUS-05 AK2: with the %s of a saved step held up by words of somebody else should say so',
  (way) => {
    const props = way === 'undo' ? withColumn : { ...withColumn, ...withRow };
    const { mine, theirs, after, seen } = together(createKindOf(table, 'table', props));
    after(() => {
      mine.perform([set({ [row1]: way === 'undo' ? height : null })]);
    });
    after(() => {
      if (way === 'redo') mine.undo();
    });
    after(() => {
      write(mine, 'Mine');
    });
    mine.loseConnection();
    after(() => {
      write(theirs, 'Friday');
    });

    mine[way]();
    after(() => {
      mine.connect(0);
    });

    expect(wordsOf(seen(table))).toContain('Friday');
    expect(mine.overruled).toEqual([{ object: table, props: [row1], cause: 'changed' }]);
  },
);

it('ZUS-05 AK2: with the undo of a saved text on a connector held up by words of somebody else should say so', () => {
  const [line, entry, field] = [testId(8), `captions/${row}`, `caption/${row}`];
  const { mine, theirs, after, seen } = together(createKindOf(line, 'connector'));
  after(() => {
    mine.perform([{ op: 'set', object: line, props: { [entry]: { at: 0.25, offset: 0 } } }]);
  });
  after(() => {
    write(mine, 'Mine', field, line);
  });
  mine.loseConnection();
  after(() => {
    write(theirs, 'Friday', field, line);
  });

  mine.undo();
  after(() => {
    mine.connect(0);
  });

  expect(wordsOf(seen(line), field)).toContain('Friday');
  expect(mine.overruled).toEqual([{ object: line, props: [entry], cause: 'changed' }]);
});
