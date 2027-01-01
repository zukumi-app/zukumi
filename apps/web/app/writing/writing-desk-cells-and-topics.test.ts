import { kinds, plainText, type BoardObject, type WritableProps } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { boardObject } from '../board/test-support';
import { jonas, newId, openTab, pass } from '../connection/test-support';
import {
  begunWith,
  noText,
  server,
  session,
  engine,
  desk,
  field,
  format,
  formatted,
  prepareDesk,
  type,
  onBoard,
  open,
  savedText,
} from './test-support';

beforeEach(prepareDesk);

const row = '00000000-0000-4000-8000-0000000000a1';
const column = '00000000-0000-4000-8000-0000000000a2';
const cell = `cell/${row}/${column}`;

function createTable(): BoardObject {
  const object = newId();
  const props: WritableProps<'table'> = {
    x: 0,
    y: 0,
    order: 'V00000',
    header: true,
    density: 'regular',
    ...{ fontSize: 24, align: 'start', verticalAlign: 'middle' },
    [`rows/${row}`]: { rank: 'V00000', height: 44 },
    [`columns/${column}`]: { rank: 'V00000', width: 160 },
  };
  session.perform({ operations: [{ op: 'create', object, kind: 'table', props }] });
  return onBoard(object);
}

function createTopic(): BoardObject {
  const object = newId();
  const props = { ...kinds.mindmap_node.defaults(), x: 0, y: 0, order: 'V00000' };
  session.perform({ operations: [{ op: 'create', object, kind: 'mindmap_node', props }] });
  return onBoard(object);
}

it('OBJ-08: with a cell nobody has written in should stay open and save the text', async () => {
  const table = createTable();
  await pass();
  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });
  const opened = field;
  session.perform({ operations: [{ op: 'set', object: table.id, props: { x: 5 } }] });
  expect(opened.isOpen).toBe(true);

  type('Lend');
  await pass(400);

  const saved = server.board.state.objects.get(table.id)?.texts[cell]?.content;
  expect(plainText(saved ?? noText)).toBe('Lend');
  expect(opened.isOpen).toBe(true);
});

it('OBJ-08, ZUS-01 AK4: with the row deleted by someone else should close and keep the text', async () => {
  const table = createTable();
  await pass();
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });
  type('Lend');
  await pass(400);

  other.session.perform({
    operations: [{ op: 'set', object: table.id, props: { [`rows/${row}`]: null } }],
  });
  await pass();

  expect(field.isOpen).toBe(false);
  expect(session.state.keptTexts).toMatchObject([{ object: table.id, field: cell }]);
});

it('OBJ-10, ZFL-13: with the table locked by someone else while writing should go on, save and take it back', async () => {
  const table = createTable();
  await pass();
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });
  type('Lend');

  other.session.perform({ operations: [{ op: 'set', object: table.id, props: { locked: true } }] });
  await pass(400);
  type(' me');
  await pass(400);
  const wasOpen = field.isOpen;
  desk.end();
  const saved = savedText(table.id, cell);
  const action = session.undo();
  if (action?.type === 'text') desk.revertPhase(action.phase, 'undo');
  await pass();

  expect(wasOpen).toBe(true);
  expect(saved).toBe('Lend me');
  expect(savedText(table.id, cell)).toBe('');
  expect(session.state.keptTexts).toEqual([]);
});

it('OBJ-08 AK2: with Tab in the last cell should save it and go on in a new row', async () => {
  const table = createTable();
  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });
  type('Bread');

  const isTaken = field.onKey('next_right');
  await pass();

  expect(isTaken).toBe(true);
  const saved = server.board.state.objects.get(table.id);
  const [, added] = Object.keys(saved?.props ?? {}).filter((name) => name.startsWith('rows/'));
  expect(plainText(saved?.texts[cell]?.content ?? noText)).toBe('Bread');
  expect(field.document.place.object).toBe(table.id);
  expect(field.document.place.field).toBe(`${added?.replace('rows', 'cell') ?? ''}/${column}`);
});

it('OBJ-08 AK2: with an arrow at the edge of the table should leave the caret where it is', () => {
  desk.begin({ object: createTable(), field: cell, isDraft: false, caret: 'end' });

  expect(field.onKey('up')).toBe(false);
  expect(field.isOpen).toBe(true);
});

it.each([
  ['ltr', 'right'],
  ['rtl', 'left'],
] as const)(
  'OBJ-08: with columns running %s, the arrow to the %s should lead to the next cell',
  (direction, key) => {
    const table = createTable();
    const next = '00000000-0000-4000-8000-0000000000a3';
    const added = { [`columns/${next}`]: { rank: 'V00001', width: 160 } };
    session.perform({ operations: [{ op: 'set', object: table.id, props: added }] });
    const grid = { direction, rows: [], columns: [], width: 0, height: 0 };
    engine.tableGrid.mockReturnValue(grid);
    desk.begin({ object: onBoard(table.id), field: cell, isDraft: false, caret: 'end' });

    const begin = vi.spyOn(desk, 'begin');

    field.onKey(key);

    expect(begin).toHaveBeenCalledWith(
      expect.objectContaining({ field: `cell/${row}/${next}`, caret: 'start' }),
    );
  },
);

it('with an object that has no text should not open a field', () => {
  open(createTable());

  expect(engine.beginWriting).not.toHaveBeenCalled();
  expect(desk.object).toBeNull();
});

it('OBJ-11 AK1: with Tab in a topic should add one to it and go on there', async () => {
  const root = createTopic();
  open(root);
  type('Garden');

  field.onKey('next_right');
  await pass();

  const written = session.view.get(field.document.place.object);
  expect(savedText(root.id)).toBe('Garden');
  expect(written?.id).not.toBe(root.id);
  expect(written?.props).toMatchObject({ branch: root.id, side: 'right' });
});

it('OBJ-11 AK1: with Enter in a topic without any text should add nothing', () => {
  open(createTopic());

  field.onKey('enter');

  expect(session.view.size).toBe(1);
});

const look = `looks/${row}`;

it('OBJ-08 AK6: with a size chosen while writing should change the whole cell and tell the bar', async () => {
  const table = createTable();
  await pass();
  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });
  type('Lend');
  field.onFormat(format);
  expect(formatted).toHaveBeenLastCalledWith({
    ...format,
    size: { own: null, table: 24 },
    ink: null,
  });

  desk.run({ type: 'size', fontSize: 40 });
  await pass(400);

  const saved = server.board.state.objects.get(table.id);
  expect(saved?.props).toHaveProperty(look, { [column]: { fontSize: 40 } });
  expect(plainText(saved?.texts[cell]?.content ?? noText)).toBe('Lend');
  expect(formatted).toHaveBeenLastCalledWith({
    ...format,
    size: { own: 40, table: 24 },
    ink: null,
  });
  expect(field.isOpen).toBe(true);
});

it('OBJ-08 AK6: with the size of the table chosen again should follow the table', async () => {
  const table = createTable();
  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });
  desk.run({ type: 'size', fontSize: 40 });

  desk.run({ type: 'size', fontSize: null });
  await pass();

  expect(server.board.state.objects.get(table.id)?.props).toHaveProperty(look, {});
});

it('OBJ-08 AK6: with a size chosen in a table that is not on the board yet should save both', async () => {
  const props = { ...createTable().props };
  const draft = boardObject('table', props, { id: newId() });
  desk.begin({ object: draft, field: cell, isDraft: true, caret: 'end' });

  desk.run({ type: 'size', fontSize: 40 });
  type('Lend');
  await pass(400);

  expect(server.board.state.objects.get(draft.id)?.props).toHaveProperty(look, {
    [column]: { fontSize: 40 },
  });
});

it.each(['text', 'shape'] as const)(
  'with a size chosen while writing in a %s should change all of it and tell the bar',
  async (kind) => {
    const object = newId();
    const props = { ...kinds[kind].defaults(), x: 0, y: 0, order: 'V00000', fontSize: 20 };
    session.perform({ operations: [{ op: 'create', object, kind, props }] });
    desk.begin({ object: onBoard(object), field: 'text', isDraft: false, caret: 'end' });
    type('Lend');
    field.onFormat(format);

    desk.run({ type: 'size', fontSize: 36 });
    await pass(400);

    expect(server.board.state.objects.get(object)?.props).toMatchObject({ fontSize: 36 });
    expect(formatted).toHaveBeenLastCalledWith({ ...format, size: { whole: 36 }, ink: 'ink' });
    expect(field.isOpen).toBe(true);
  },
);

it('OBJ-08 AK7: with an empty cell that has a look should begin the text with it', () => {
  const table = createTable();
  const marks = [{ type: 'bold' }];
  session.perform({
    operations: [{ op: 'set', object: table.id, props: { [look]: { [column]: { marks } } } }],
  });

  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });

  expect(field.startMarks).toEqual(marks);
});

it('OBJ-08 AK7: with the look of the open empty cell changed by somebody else should tell the field', async () => {
  const table = createTable();
  const marks = [{ type: 'bold' }];
  await pass();
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  desk.begin({ object: table, field: cell, isDraft: false, caret: 'end' });

  other.session.perform({
    operations: [{ op: 'set', object: table.id, props: { [look]: { [column]: { marks } } } }],
  });
  await pass();

  expect(begunWith).toHaveBeenLastCalledWith(marks);
});
