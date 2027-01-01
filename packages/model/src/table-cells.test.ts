import { expect, it } from 'vitest';
import { cellField, columnsOf, rowsOf, tableOf } from './kinds/table.ts';
import { emptyTextField } from './rich-text.ts';
import { tableCells, tableWithOnly } from './table-cells.ts';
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

/** Two rows of two cells, the first row names the columns. */
function namedTable() {
  const table = objectOf('table', testId(1), { ...tableOf(2, 2, idSource()), header: true });
  if (table.kind !== 'table') throw new Error('This is a table.');
  const fields = rowsOf(table.props).flatMap((row) =>
    columnsOf(table.props).map((column) => cellField(row.id, column.id)),
  );
  const texts = Object.fromEntries(
    fields.map((field, index) => [
      field,
      { ...emptyTextField(table.id), content: richText(`cell ${String(index + 1)}`) },
    ]),
  );
  return { ...table, texts };
}

it.each([
  ['the first column', 'columns', 0, { cells: [['cell 1'], ['cell 3']], header: true }],
  ['the last column', 'columns', 1, { cells: [['cell 2'], ['cell 4']], header: true }],
  ['the row with the names', 'rows', 0, { cells: [['cell 1', 'cell 2']], header: true }],
  ['another row', 'rows', 1, { cells: [['cell 3', 'cell 4']], header: false }],
] as const)(
  'ZFL-16 AK4: should keep nothing else when only %s is wanted',
  (_case, kind, at, { cells, header }) => {
    const table = namedTable();
    const lines = kind === 'rows' ? rowsOf(table.props) : columnsOf(table.props);

    const part = tableWithOnly(table, `${kind}/${lines[at]?.id ?? ''}`);

    expect(tableCells(part)).toEqual(cells);
    expect(Object.keys(part.texts)).toHaveLength(2);
    expect(part.props.header).toBe(header);
  },
);
