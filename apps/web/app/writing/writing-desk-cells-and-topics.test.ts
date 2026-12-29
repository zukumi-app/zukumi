import { kinds, plainText, type BoardObject, type WritableProps } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { jonas, newId, openTab, pass } from '../connection/test-support';
import {
  noText,
  server,
  session,
  engine,
  desk,
  field,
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
