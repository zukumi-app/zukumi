import {
  cellField,
  columnsOf,
  kinds,
  plainText,
  rowsOf,
  type DocumentView,
  without,
} from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { ListInsertion, type ListBoard } from './list-insertion';

const props = without(kinds.note.defaults(), 'author');
const emptyBoard: DocumentView = { size: 0, get: () => undefined, ids: () => [] };
const before = { center: { x: 5, y: 5 }, zoom: 2 };
const elsewhere = { center: { x: 900, y: 5 }, zoom: 0.5 };

function open({ movesTo = before } = {}) {
  const camera = {
    view: before,
    include: vi.fn<ListBoard['engine']['camera']['include']>(() => {
      camera.view = movesTo;
    }),
    jumpTo: vi.fn<ListBoard['engine']['camera']['jumpTo']>(),
  };
  const board = {
    engine: {
      freePlace: vi.fn<ListBoard['engine']['freePlace']>(() => ({ x: 10, y: 10 })),
      camera,
    },
    session: { view: emptyBoard },
    preview: vi.fn<ListBoard['preview']>(),
    perform: vi.fn<ListBoard['perform']>(),
  };
  const list = new ListInsertion({
    board: () => board,
    templates: () => ({
      note: { kind: 'note', props },
      table: { kind: 'table', props: kinds.table.defaults() },
    }),
  });
  const shown = () => board.preview.mock.lastCall?.[1] ?? [];
  return { board, list, shown };
}

it('NOT-06 AK1: with a list typed should show its notes without creating them', () => {
  const { board, list, shown } = open();

  list.preview([['Bread', 'Milk']], 'notes');

  expect(shown()).toHaveLength(2);
  expect(board.engine.freePlace).toHaveBeenCalledWith({ width: 420, height: 200 }, 'note');
  expect(board.perform).not.toHaveBeenCalled();
});

it('NOT-06 AK2: with the preview confirmed should create the same notes in one step', async () => {
  const { board, list, shown } = open();
  list.preview([['Bread', 'Milk']], 'notes');
  const previewed = shown().map(({ id }) => id);

  await list.confirm();

  expect(board.perform).toHaveBeenCalledOnce();
  expect(board.perform.mock.lastCall?.[1]).toEqual(previewed);
  expect(shown()).toEqual([]);
});

it('NOT-06 AK2: with exactly 500 notes should create all of them in one step', async () => {
  const { board, list, shown } = open();
  list.preview([Array.from({ length: 500 }, () => 'x')], 'notes');
  const previewed = shown().map(({ id }) => id);

  await list.confirm();

  expect(previewed).toHaveLength(500);
  expect(board.perform).toHaveBeenCalledOnce();
  expect(board.perform.mock.lastCall?.[1]).toEqual(previewed);
});

it('NOT-06 AK2: with more than 500 notes should show none of them', async () => {
  const { board, list, shown } = open();
  list.preview([Array.from({ length: 501 }, () => 'x')], 'notes');

  await list.confirm();

  expect(shown()).toEqual([]);
  expect(board.perform).not.toHaveBeenCalled();
});

it('NOT-06 AK1: with a preview should make sure that all notes are visible', () => {
  const { board, list, shown } = open();

  list.preview([['Bread', 'Milk']], 'notes');

  expect(board.engine.camera.include).toHaveBeenCalledWith(shown().map(({ id }) => id));
});

it('NOT-06 AK1: with the list given up should return to where the person was', () => {
  const { board, list, shown } = open({ movesTo: elsewhere });
  list.preview([['Bread', 'Milk']], 'notes');

  list.giveUp();

  expect(shown()).toEqual([]);
  expect(board.engine.camera.jumpTo).toHaveBeenCalledExactlyOnceWith(before);
});

it('NOT-06 AK1: with the preview confirmed should stay where the notes are', async () => {
  const { board, list } = open({ movesTo: elsewhere });
  list.preview([['Bread', 'Milk']], 'notes');

  await list.confirm();

  expect(board.engine.camera.jumpTo).not.toHaveBeenCalled();
});

it('ZFL-16 AK2: with a single text pasted should lay a note around the pointer', async () => {
  const { board, list } = open();

  await list.addAt('Bread', { x: 100, y: 100 });

  expect(board.perform.mock.lastCall?.[0]).toMatchObject([
    { op: 'create', kind: 'note', props: { x: 0, y: 0 } },
    { op: 'text' },
  ]);
});

it('OBJ-08 AK3: with a table wanted should create one with the texts in its cells', async () => {
  const { board, list, shown } = open();
  list.preview(
    [
      ['Name', 'Task'],
      ['Mira', ''],
    ],
    'table',
  );
  expect(shown()).toMatchObject([{ kind: 'table' }]);

  await list.confirm();

  const [operations = []] = board.perform.mock.lastCall ?? [];
  expect(operations.map(({ op }) => op)).toEqual(['create', 'text', 'text', 'text']);
});

it('OBJ-08 AK3: with rows of different lengths should put every text into the cell of its row and column', async () => {
  const { board, list } = open();
  const rows = [
    ['Name', 'Task'],
    ['Mira', ''],
    ['Jonas', 'Paint'],
  ];
  list.preview(rows, 'table');

  await list.confirm();

  const [, , texts = []] = board.perform.mock.lastCall ?? [];
  const [created] = board.perform.mock.lastCall?.[0] ?? [];
  if (created?.op !== 'create' || created.kind !== 'table')
    throw new Error('No table has been created');
  const table = { ...kinds.table.defaults(), ...created.props };
  const [lines, columns] = [rowsOf(table), columnsOf(table)];
  const cells = lines.map((row) =>
    columns.map((column) => {
      const field = cellField(row.id, column.id);
      const written = texts.find((text) => text.field === field);
      return written === undefined ? '' : plainText(written.content);
    }),
  );
  expect(cells).toEqual(rows);
});

it('OBJ-08 AK3: with more columns than a table can have should show nothing', () => {
  const { list, shown } = open();

  list.preview([Array.from({ length: 31 }, () => 'x')], 'table');

  expect(shown()).toEqual([]);
});
