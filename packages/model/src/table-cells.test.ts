import { expect, it } from 'vitest';
import { cellField, columnsOf, rowsOf, tableOf } from './kinds/table.ts';
import { emptyTextField } from './rich-text.ts';
import { tableCells } from './table-cells.ts';
import { idSource, objectOf, richText, testId } from './test-support/factories.ts';

it('SVE-07 AK1, ZFL-16 AK4: with cells written in any order should give rows and columns as they stand', () => {
  const table = objectOf('table', testId(1), tableOf(2, 2, idSource()));
  if (table.kind !== 'table') throw new Error('This is a table.');
  const [first, second] = rowsOf(table.props);
  const [left, right] = columnsOf(table.props);
  if (first === undefined || second === undefined || left === undefined || right === undefined)
    throw new Error('It has four cells.');
  const written = (...lines: string[]) => ({
    ...emptyTextField(table.id),
    content: richText(...lines),
  });

  const cells = tableCells({
    ...table,
    texts: {
      [cellField(second.id, left.id)]: written('Paint', 'and brush'),
      [cellField(first.id, right.id)]: written('Cost'),
      [cellField(first.id, left.id)]: written('Name'),
    },
  });

  expect(cells).toEqual([
    ['Name', 'Cost'],
    ['Paint\nand brush', ''],
  ]);
});
