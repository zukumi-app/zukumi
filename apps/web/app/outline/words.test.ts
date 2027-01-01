import {
  cellField,
  columnTitleField,
  tableOf,
  columnsOf,
  rowsOf,
  type BoardObject,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, withTexts } from '../board/test-support';
import { fieldsOf } from './words';
import { linesOf } from './object-words';

const text = (key: string): string => key;

const wordsOf = (object: BoardObject): string =>
  linesOf(object, text)
    .map(({ parts }) => parts.map(({ words }) => words).join(''))
    .join('\n');

/** As the server gives them. Others do not count as entries. */
const ids = {
  first: '00000000-0000-4000-8000-000000000001',
  later: '00000000-0000-4000-8000-000000000002',
  todo: '00000000-0000-4000-8000-000000000003',
};

it('BAR-02 AK1: with a long text should show all of it', () => {
  const long = 'Leim und Schrauben '.repeat(20).trim();

  expect(wordsOf(boardObject('note', {}, { text: long }))).toBe(long);
});

it('BAR-02 AK1: with a table should read it row by row', () => {
  let count = 0;
  const table = boardObject('table', {
    ...tableOf(2, 2, () => {
      count += 1;
      return `00000000-0000-4000-8000-00000000000${String(count)}`;
    }),
  });
  const [[first, second], [left, right]] = [rowsOf(table.props), columnsOf(table.props)];
  const field = (row = first, column = left) => cellField(row?.id ?? '', column?.id ?? '');

  const filled = withTexts(table, {
    [field(second, right)]: 'D',
    [field(first, left)]: 'A',
    [field(first, right)]: 'B',
  });

  expect(wordsOf(filled)).toBe('A · B\nboard.describe.empty · D');
  expect(fieldsOf(filled)).toEqual([
    field(first, left),
    field(first, right),
    field(second, left),
    field(second, right),
  ]);
});

it('BAR-02 AK1: with a checklist should say of every item whether it is done', () => {
  const note = boardObject('note', {}, { text: '' });
  const item = (words: string, checked: boolean) => ({
    type: 'paragraph' as const,
    attrs: { list: 'check' as const, level: 0, checked },
    content: [{ type: 'text' as const, text: words }],
  });
  const plain = { type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Buy' }] };
  const content = {
    type: 'doc' as const,
    content: [plain, item('Glue', true), item('Wood', false)],
  };
  const field = note.texts['text'];
  if (field === undefined) throw new Error('A note has a text');

  expect(wordsOf({ ...note, texts: { text: { ...field, content } } })).toBe(
    'Buy\nwriting.ticked · Glue\nwriting.unticked · Wood',
  );
});

it('BAR-02 AK1: with a kanban board should read its title and those of its columns', () => {
  const kanban = boardObject(
    'kanban',
    { [`columns/${ids.todo}`]: { rank: 'V', width: 264 } },
    { text: 'Umzug' },
  );

  expect(wordsOf(withTexts(kanban, { [columnTitleField(ids.todo)]: 'Offen' }))).toBe(
    'Umzug\nOffen',
  );
});

it('BAR-02 AK1, OBJ-13 AK1: with swimlanes should read their title and those of the lanes in their order', () => {
  const lanes = boardObject(
    'lanes',
    {
      [`lanes/${ids.later}`]: { rank: 'W', size: 200 },
      [`lanes/${ids.first}`]: { rank: 'V', size: 200 },
    },
    { text: 'Umzug' },
  );

  expect(
    wordsOf(withTexts(lanes, { [`title/${ids.later}`]: 'Garten', [`title/${ids.first}`]: 'Haus' })),
  ).toBe('Umzug\nHaus\nGarten');
});

it('with a picture should read what it shows, and offer no text to write in', () => {
  const picture = boardObject('image', { alternative: 'Eine Leiter' });

  expect(wordsOf(picture)).toBe('Eine Leiter');
  expect(fieldsOf(picture)).toEqual([]);
});

it('OBJ-04 AK22, BAR-02 AK1: with several texts on a connector should read them along the line', () => {
  const id = crypto.randomUUID();
  const place = { at: 0.2, offset: 0 };
  const connector = boardObject('connector', { [`captions/${id}`]: place }, { text: 'Middle' });
  const written = withTexts(connector, { [`caption/${id}`]: 'Start' });

  expect(wordsOf(written)).toBe('Start\nMiddle');
  expect(fieldsOf(written)).toEqual([`caption/${id}`, 'text']);
});

it('OBJ-04 AK18, BAR-02 AK1: with nothing on a connector should offer its first text to write in', () => {
  expect(fieldsOf(boardObject('connector'))).toEqual(['text']);
});

it('SPR-03 AK3: with a direction chosen should keep it, and tell the words of Zukumi from those of the board', () => {
  const note = boardObject('note', {}, { text: '' });
  const content = {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph' as const,
        attrs: { list: 'check' as const, level: 0, checked: true },
        direction: 'rtl' as const,
        content: [{ type: 'text' as const, text: 'Glue' }],
      },
      { type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'غراء' }] },
    ],
  };
  const field = note.texts['text'];
  if (field === undefined) throw new Error('A note has a text');

  expect(linesOf({ ...note, texts: { text: { ...field, content } } }, text)).toEqual([
    {
      direction: 'rtl',
      parts: [
        { words: 'writing.ticked', isAdded: true },
        { words: ' · Glue', isAdded: false },
      ],
    },
    { direction: 'auto', parts: [{ words: 'غراء', isAdded: false }] },
  ]);
});
