import { describe, expect, it } from 'vitest';
import { exampleObject } from '../example-object.ts';
import { isAllowedChange } from '../known-names.ts';
import { boardObjectSchema } from '../objects.ts';
import { testId } from '../test-support/factories.ts';
import { lookOf, withLooks } from './table-looks.ts';
import {
  cellFontSize,
  cellsOfLine,
  looksOfNewLine,
  looksWithoutLine,
  table,
  type TableProps,
} from './table.ts';

const [head, first, second] = [testId(1), testId(2), testId(3)];
const [left, right, added] = [testId(4), testId(5), testId(6)];

function propsWith(changed: Record<string, unknown> = {}): TableProps {
  const row = (rank: string) => ({ rank, height: 48 });
  const column = (rank: string) => ({ rank, width: 90 });
  return table.schema.parse({
    ...table.defaults(),
    ...{ x: 0, y: 0, order: 'V00000' },
    [`rows/${head}`]: row('V00000'),
    [`rows/${first}`]: row('W00000'),
    [`rows/${second}`]: row('X00000'),
    [`columns/${left}`]: column('V00000'),
    [`columns/${right}`]: column('W00000'),
    ...changed,
  });
}
const large = { fontSize: 40 };
const bold = { marks: [{ type: 'bold' as const }] };

describe('the size of a cell', () => {
  it('OBJ-08 AK6: without a size of its own should follow the table', () => {
    const props = propsWith({ fontSize: 18, [`looks/${first}`]: { [left]: large } });

    expect(cellFontSize(props, { row: first, column: left })).toBe(40);
    expect(cellFontSize(props, { row: first, column: right })).toBe(18);
  });

  it('OBJ-08 AK6: with a cell changed should keep the others of the row', () => {
    const props = propsWith({ [`looks/${first}`]: { [left]: large } });

    expect(withLooks(props, [[{ row: first, column: right }, bold]])).toEqual({
      [`looks/${first}`]: { [left]: large, [right]: bold },
    });
  });

  it('OBJ-08 AK6: with the last look taken away should keep an empty entry, and none where none was', () => {
    const props = propsWith({ [`looks/${first}`]: { [left]: large } });

    const changed = withLooks(props, [
      [{ row: first, column: left }, {}],
      [{ row: second, column: left }, {}],
    ]);

    expect(changed).toEqual({ [`looks/${first}`]: {} });
  });

  it.each([
    ['a size out of range', { fontSize: 5000 }],
    ['the same mark twice', { marks: [{ type: 'bold' }, { type: 'bold' }] }],
    ['a link', { marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] }],
    ['anything unknown', { blinking: true }],
  ])('OBJ-08 AK6: with %s should refuse the look', (_name, look) => {
    const object = exampleObject('table', testId(9));

    expect(isAllowedChange(object, { [`looks/${first}`]: { [left]: look } })).toBe(false);
    expect(isAllowedChange(object, { [`looks/${first}`]: { [left]: large } })).toBe(true);
  });

  it('OBJ-08 AK6: with looks saved should read the table with them', () => {
    const object = exampleObject('table', testId(9));
    const props = { ...object.props, [`looks/${first}`]: { [left]: large } };

    expect(boardObjectSchema.parse({ ...object, props }).props).toEqual(props);
  });
});

describe('the looks of rows and columns', () => {
  it('OBJ-08 AK7: with a column should mean its cells without the head', () => {
    const rows = (props: TableProps) => cellsOfLine(props, 'columns', left).map(({ row }) => row);

    expect(rows(propsWith({ header: true }))).toEqual([first, second]);
    expect(rows(propsWith({ header: false }))).toEqual([head, first, second]);
  });

  it('OBJ-08 AK7: with the first row should mean the cells of the head', () => {
    expect(cellsOfLine(propsWith({ header: true }), 'rows', head)).toEqual([
      { row: head, column: left },
      { row: head, column: right },
    ]);
  });

  it('OBJ-08 AK7: with a new row should take over the looks of the one ahead', () => {
    const props = propsWith({ [`looks/${first}`]: { [left]: large } });

    expect(looksOfNewLine(props, 'rows', first, added)).toEqual({
      [`looks/${added}`]: { [left]: large },
    });
  });

  it('OBJ-08 AK7: with a new row right below the head should not look like the head', () => {
    const props = propsWith({ header: true, [`looks/${head}`]: { [left]: large } });

    expect(looksOfNewLine(props, 'rows', head, added)).toEqual({});
  });

  it('OBJ-08 AK7: with a new column should take over the looks of its neighbour, head included', () => {
    const props = propsWith({
      [`looks/${head}`]: { [left]: bold },
      [`looks/${first}`]: { [left]: large },
    });

    expect(looksOfNewLine(props, 'columns', left, added)).toEqual({
      [`looks/${head}`]: { [left]: bold, [added]: bold },
      [`looks/${first}`]: { [left]: large, [added]: large },
    });
  });

  it('OBJ-08 AK7: with a row or a column removed should remove their looks', () => {
    const props = propsWith({ [`looks/${first}`]: { [left]: large, [right]: bold } });

    expect(looksWithoutLine(props, 'rows', first)).toEqual({ [`looks/${first}`]: null });
    expect(looksWithoutLine(props, 'columns', left)).toEqual({
      [`looks/${first}`]: { [right]: bold },
    });
  });

  it('OBJ-08 AK7: with the head turned off should leave every look as it is', () => {
    const looks = { [`looks/${head}`]: { [left]: bold } };

    expect(lookOf(propsWith({ ...looks, header: false }), { row: head, column: left })).toEqual(
      bold,
    );
  });
});
