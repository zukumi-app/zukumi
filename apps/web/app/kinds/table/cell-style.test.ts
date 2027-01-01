import { emptyTextField, type ObjectOf, type RichText } from '@zukumi/model';
import { textUpdateFrom, withLook, yjsTextMerger } from '@zukumi/model/text';
import type { CellPlace } from '@zukumi/model/tables';
import { expect, it } from 'vitest';
import { boardObject } from '../../board/test-support';
import type { TextStyleChange } from '../../selection/text-style';
import { styledCells, styleOf } from './cell-style';

type Table = ObjectOf<'table'>;

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [row, full, empty] = [id(1), id(2), id(3)];
const cells: CellPlace[] = [
  { row, column: full },
  { row, column: empty },
];
const look = `looks/${row}` as const;
const wood: RichText = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Wood' }] }],
};

/** One cell says something, the other one nothing. */
function table(): Table {
  const object = boardObject('table', {
    header: true,
    ...{ [`rows/${row}`]: { rank: 'V00000', height: 48 } },
    ...{
      [`columns/${full}`]: { rank: 'V00000', width: 90 },
      [`columns/${empty}`]: { rank: 'W00000', width: 90 },
    },
  });
  const text = yjsTextMerger.begin().open(emptyTextField(object.id));
  text.add(textUpdateFrom(wood, emptyTextField(object.id)));
  const result = text.finish();
  if (!result.ok) throw new Error('The text was refused');
  return { ...object, texts: { [`cell/${row}/${full}`]: result.field } };
}

function styled(before: Table, change: TextStyleChange): Table {
  const { operations, contents } = styledCells(before, cells, change, withLook);
  const [set] = operations;
  const props = set?.op === 'set' ? set.props : {};
  const texts = Object.fromEntries(
    contents.map(({ field, after }) => [
      field,
      { ...(before.texts[field] ?? emptyTextField(before.id)), content: after },
    ]),
  );
  return {
    ...before,
    props: { ...before.props, ...props },
    texts: { ...before.texts, ...texts },
  };
}

it('OBJ-08 AK7: with bold for a row should change its text and note it for empty cells', () => {
  const after = styled(table(), { type: 'switch', name: 'bold', isOn: true });

  const marks = [{ type: 'bold' }];
  expect(after.texts[`cell/${row}/${full}`]?.content.content[0]?.content).toEqual([
    { type: 'text', text: 'Wood', marks },
  ]);
  expect(after.props[look]).toEqual({ [full]: { marks }, [empty]: { marks } });
  expect(styleOf(after, cells).switches).toMatchObject({ bold: true, italic: false });
});

it('OBJ-08 AK7: with bold and a colour taken back should leave nothing behind', () => {
  const colored = styled(styled(table(), { type: 'switch', name: 'bold', isOn: true }), {
    type: 'color',
    color: 'blue',
  });
  expect(styleOf(colored, cells).color).toBe('blue');

  const after = styled(styled(colored, { type: 'color', color: null }), {
    type: 'switch',
    name: 'bold',
    isOn: false,
  });

  expect(after.props[look]).toEqual({});
  expect(after.texts[`cell/${row}/${full}`]?.content).toEqual(wood);
});

it('OBJ-08 AK7: with a size for a row should leave the texts alone', () => {
  const { operations, texts } = styledCells(
    table(),
    cells,
    { type: 'size', fontSize: 40 },
    withLook,
  );

  expect(operations).toHaveLength(1);
  expect(texts).toEqual([]);
});

it('OBJ-08 AK7: with cells that differ should show no common value', () => {
  const before = table();
  const props = {
    ...before.props,
    [look]: { [full]: { fontSize: 40 }, [empty]: { marks: [{ type: 'bold' as const }] } },
  };

  const style = styleOf({ ...before, props }, cells);

  expect(style.fontSize).toBeUndefined();
  expect(style.color).toBeNull();
  expect(style.switches.bold).toBe('mixed');
});
