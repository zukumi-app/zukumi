import { emptyTextField, type BoardObject, type Id, type RichText } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it } from 'vitest';
import { pass } from '../connection/test-support';
import type { TextFormat } from './text-field';
import {
  server,
  session,
  desk,
  field,
  commanded,
  formatted,
  asked,
  checked,
  prepareDesk,
  createNote,
  open,
} from './test-support';

beforeEach(prepareDesk);

const format: TextFormat = {
  look: {
    switches: ['bold'],
    color: null,
    link: null,
    list: null,
    direction: null,
    asksForDirection: false,
  },
  marked: null,
};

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

  expect(formatted.mock.calls).toEqual([[format], [null]]);
});

it('OBJ-01 AK3: with a field that only waits should not show the bar before the first character', () => {
  open(createNote(), { isWaiting: true });

  field.onFormat(format);
  expect(formatted).not.toHaveBeenCalled();
  field.onStart();
  field.onFormat(format);

  expect(formatted).toHaveBeenCalledWith(format);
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
