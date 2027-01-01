import { emptyTextField, kinds, type BoardObject, type Id, type RichText } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it } from 'vitest';
import { newId, pass } from '../connection/test-support';
import {
  server,
  session,
  desk,
  field,
  commanded,
  format,
  formatted,
  asked,
  checked,
  full,
  prepareDesk,
  onBoard,
  createNote,
  open,
} from './test-support';

beforeEach(prepareDesk);

const shopping: RichText = {
  type: 'doc',
  content: ['Bread', 'Milk'].map((text) => ({
    type: 'paragraph',
    attrs: { list: 'check', level: 0, checked: false },
    content: [{ type: 'text', text }],
  })),
};
const ticksOf = (id: Id) =>
  server.board.state.objects
    .get(id)
    ?.texts['text']?.content.content.map(({ attrs }) => attrs?.checked);

async function createList(): Promise<BoardObject> {
  const note = createNote();
  const empty = emptyTextField(note.id);
  const update = textUpdateFrom(shopping, empty);
  session.perform({
    operations: [{ op: 'text', object: note.id, field: 'text', generation: note.id, update }],
  });
  await pass();
  return note;
}

it('OBJ-01 AK3: with writing should tell the bar what is marked, and that it is over', () => {
  open(createNote());

  field.onFormat(format);
  desk.end();

  expect(formatted.mock.calls).toEqual([[{ ...format, size: { limit: null }, ink: null }], [null]]);
});

it('OBJ-01 AK3: with a field that only waits should not show the bar before the first character', () => {
  open(createNote(), { isWaiting: true });

  field.onFormat(format);
  expect(formatted).not.toHaveBeenCalled();
  field.onStart();
  field.onFormat(format);

  expect(formatted).toHaveBeenCalledWith({ ...format, size: { limit: null }, ink: null });
});

it('OBJ-01 AK3: with a command from the bar should hand it to the text, and nothing without one', () => {
  desk.run({ type: 'bold' });
  expect(commanded).not.toHaveBeenCalled();
  open(createNote());

  desk.run({ type: 'bold' });
  field.onAsk('link');

  expect(commanded).toHaveBeenCalledWith({ type: 'bold' });
  expect(asked).toHaveBeenCalledWith('link');
});

it('OBJ-01 AK3, ZFL-13: with a box pressed on the board should tick the item and take it back', async () => {
  const { id } = await createList();

  desk.check({ object: id, field: 'text', paragraph: 1, checked: true });
  await pass();
  const ticked = ticksOf(id);
  const action = session.undo();
  if (action?.type === 'text') desk.revertPhase(action.phase, 'undo');
  await pass();

  expect(ticked).toEqual([false, true]);
  expect(ticksOf(id)).toEqual([false, false]);
  expect(checked).toHaveBeenCalledExactlyOnceWith(true);
});

it('OBJ-01 AK3: with a locked object, or a line that is no item, should tick nothing', async () => {
  const { id } = await createList();
  desk.check({ object: id, field: 'text', paragraph: 7, checked: true });
  session.perform({ operations: [{ op: 'set', object: id, props: { locked: true } }] });

  desk.check({ object: id, field: 'text', paragraph: 0, checked: true });
  await pass();

  expect(ticksOf(id)).toEqual([false, false]);
  expect(checked).not.toHaveBeenCalled();
});

it('OBJ-05 AK5: with the title of a frame should ask for one line without lists', () => {
  const object = newId();
  const place = { x: 0, y: 0, order: 'V00000' };
  const props = { ...kinds.frame.defaults(), ...place };
  session.perform({ operations: [{ op: 'create', object, kind: 'frame', props }] });

  open(onBoard(object));

  expect(field.isOneLine).toBe(true);
  expect(field.tools()).not.toContain('list');
});

it('with a text whose signs have a meaning should offer nothing that they do not say', () => {
  const object = newId();
  const place = { x: 0, y: 0, order: 'V00000', readAs: 'markdown' } as const;
  const props = { ...kinds.text.defaults(), ...place };
  session.perform({ operations: [{ op: 'create', object, kind: 'text', props }] });

  open(onBoard(object));

  expect(field.tools()).toEqual(['form']);
});

it('with another form chosen while writing should keep the field and offer other tools', () => {
  const object = newId();
  const place = { x: 0, y: 0, order: 'V00000' };
  const props = { ...kinds.text.defaults(), ...place };
  session.perform({ operations: [{ op: 'create', object, kind: 'text', props }] });
  open(onBoard(object));
  field.onStart();
  field.onFormat({ ...format, tools: field.tools() });

  session.perform({ operations: [{ op: 'set', object, props: { readAs: 'markdown' } }] });

  expect(desk.object).toBe(object);
  expect(formatted.mock.lastCall).toEqual([{ ...format, tools: ['form'], size: null, ink: null }]);
});

it('with a text that has no room for more should tell the page', () => {
  open(createNote());

  field.onFull();

  expect(full).toHaveBeenCalledOnce();
});

it('OBJ-05 AK5: with a text that offers no tools should show no bar', () => {
  open(createNote());

  field.onFormat({ ...format, tools: [] });

  expect(formatted).not.toHaveBeenCalled();
});
