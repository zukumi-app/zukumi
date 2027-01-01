import {
  cellField,
  columnsOf,
  rowsOf,
  standaloneCopies,
  tableOf,
  type BoardObject,
  type ObjectOf,
} from '@zukumi/model';
import { assigneeProperty } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject, inCharge, withTexts, savedWith } from '../board/test-support';
import { clipHtml, clipText, readClip } from './board-clip';

const id = '00000000-0000-4000-8000-000000000001';
const board = '00000000-0000-4000-8000-0000000000b0';
const shape = boardObject('shape', { variant: 'star' }, { id, text: 'a < b & "c"' });

it('ZFL-16 AK2: with objects copied should read the same objects again', () => {
  expect(readClip(clipHtml({ board, objects: [shape] }))).toEqual({ board, objects: [shape] });
});

it('OBJ-04 AK21, ZFL-16 AK2: with texts of their own look on a connector should read them again', () => {
  const connector = boardObject(
    'connector',
    {
      textPlace: { at: 0.6, offset: 0, textDirection: 'across', fontSize: 40 },
      [`captions/${board}`]: {
        at: 0.2,
        offset: 12,
        textDirection: 'along',
        fontSize: 14,
        ownLook: true,
      },
    },
    { id, text: 'Yes' },
  );

  expect(readClip(clipHtml({ board, objects: [connector] }))).toEqual({
    board,
    objects: [connector],
  });
});

it('OBJ-09 AK2: with people in charge left in by another tab should put nobody in charge of the copy', () => {
  const person = crypto.randomUUID();
  const entry = assigneeProperty(person);
  const note = boardObject('note', inCharge(person));

  const clip = readClip(clipHtml({ board, objects: [note] }));

  expect(clip?.objects.map(({ props }) => entry in props)).toEqual([false]);
});

it('ZFL-16 AK4: with objects copied should give other programs their text in order', () => {
  const objects = [boardObject('note', {}, { text: 'One' }), boardObject('note'), shape];

  expect(clipText(objects)).toBe('One\na < b & "c"');
  expect(clipHtml({ board, objects })).toContain('<p>One</p><p>a &lt; b &amp; "c"</p>');
});

it('ZFL-16 AK4: with a text that the object no longer shows should copy only what is to be seen', () => {
  const note = withTexts(boardObject('note', {}, { id, text: 'Title' }), {
    description: 'Details',
  });
  const card = withTexts(boardObject('card', {}, { id, text: 'Title' }), {
    description: 'Details',
  });

  const [copy, kept] = [note, card].map((object) => standaloneCopies([object], () => undefined));

  expect(clipText(copy ?? [])).toBe('Title');
  expect(clipHtml({ board, objects: copy ?? [] })).not.toContain('Details');
  expect(clipText(kept ?? [])).toBe('Title\nDetails');
  expect(note.texts).toHaveProperty('description');
});

// Wrong on purpose, as somebody else may have written it.
function withUnknownFill(object: BoardObject): BoardObject {
  return savedWith(object, { fill: 'glitter' });
}

/** Two rows of two cells, written from the last to the first, with one cell left empty. */
function writtenTable(header: boolean, name = 'Name', cost = 'Cost'): ObjectOf<'table'> {
  const props = { ...tableOf(2, 2, () => crypto.randomUUID()), header };
  const table = boardObject('table', props);
  const [first, second] = rowsOf(table.props);
  const [left, right] = columnsOf(table.props);
  if (first === undefined || second === undefined || left === undefined || right === undefined) {
    throw new Error('It has four cells.');
  }
  return withTexts(table, {
    [cellField(second.id, left.id)]: 'Paint\n& brush',
    [cellField(first.id, right.id)]: cost,
    [cellField(first.id, left.id)]: name,
  });
}

it('ZFL-16 AK4: with a table copied should give other programs its cells by row and column', () => {
  const objects = [writtenTable(true), boardObject('note', {}, { text: 'One' })];

  expect(clipText(objects)).toBe('Name\tCost\nPaint & brush\t\nOne');
});

it.each([
  ['with a header', true, 'th'],
  ['without a header', false, 'td'],
])('ZFL-16 AK4: with a table %s copied should give it as a table', (_case, header, tag) => {
  const html = clipHtml({ board, objects: [writtenTable(header)] });

  expect(html).toContain(
    `<table><tr><${tag}>Name</${tag}><${tag}>Cost</${tag}></tr><tr><td>Paint<br>&amp; brush</td><td></td></tr></table>`,
  );
});

it('ZFL-16 AK4: with a formula in a table copied should run nothing elsewhere and stay as it is on a board', () => {
  const objects = [writtenTable(false, '=1+1', 'Holz\n@SUM(A1)')];

  const html = clipHtml({ board, objects });

  expect(clipText(objects)).toBe("'=1+1\tHolz @SUM(A1)\nPaint & brush\t");
  expect(html).toContain("<tr><td>'=1+1</td><td>Holz<br>'@SUM(A1)</td></tr>");
  expect(readClip(html)).toEqual({ board, objects });
});

it('ZFL-16 AK4: with a number in a table copied should give other programs the same number', () => {
  const objects = [writtenTable(false, '-1.200,50', '-1+1')];

  expect(clipText(objects)).toContain("-1.200,50\t'-1+1\n");
  expect(clipHtml({ board, objects })).toContain("<td>-1.200,50</td><td>'-1+1</td>");
});

it('ZFL-16 AK4: with an empty table copied should give other programs no text', () => {
  const table = boardObject(
    'table',
    tableOf(2, 2, () => crypto.randomUUID()),
  );

  expect(clipText([table])).toBe('');
});

it.each([
  ['a page from elsewhere', '<p>Hello</p>'],
  ['an attribute that is no list', '<div data-zukumi-objects="%7B%7D"></div>'],
  ['an attribute that cannot be decoded', '<div data-zukumi-objects="%E0%A4%A"></div>'],
  [
    'an object with an unknown fill',
    clipHtml({
      board,
      objects: [withUnknownFill(boardObject('shape', {}, { id }))],
    }),
  ],
])('ZFL-16 AK3: with %s should read nothing', (_case, html) => {
  expect(readClip(html)).toBeNull();
});

it('OBJ-08 AK6: with a table copied should keep the size and look of its cells', () => {
  const written = writtenTable(true);
  const [row] = rowsOf(written.props);
  const [column] = columnsOf(written.props);
  const looks = {
    [`looks/${row?.id ?? ''}`]: { [column?.id ?? '']: { fontSize: 40, marks: [{ type: 'bold' }] } },
  };
  const table = savedWith(written, looks);

  expect(readClip(clipHtml({ board, objects: [table] }))?.objects).toEqual([table]);
  expect(standaloneCopies([table], () => undefined)[0]?.props).toMatchObject(looks);
});
