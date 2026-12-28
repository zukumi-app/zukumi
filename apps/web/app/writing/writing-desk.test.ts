import { plainText } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { mira, pass } from '../connection/test-support';
import {
  server,
  session,
  engine,
  desk,
  field,
  focused,
  placed,
  stepped,
  typedIn,
  inserted,
  written,
  changed,
  endWriting,
  startWriting,
  prepareDesk,
  type,
  createNote,
  open,
  savedText,
} from './test-support';
import { FakeKey } from '../keyboard/test-support/fake-key';

beforeEach(prepareDesk);

it('OBJ-01 AK4: with typing should save it within 300 ms and once more on leaving', async () => {
  const note = createNote();
  open(note);
  type('Lend');
  await pass(299);
  expect(server.board.entries).toHaveLength(1);
  await pass(100);
  expect(savedText(note.id)).toBe('Lend');
  type(' a ladder');

  desk.end();
  await pass();

  expect(savedText(note.id)).toBe('Lend a ladder');
  expect(field.isOpen).toBe(false);
  expect(endWriting).toHaveBeenCalledTimes(1);
});

it('ZUS-05 AK4: with characters typed should not say saved before the server has them', async () => {
  const note = createNote();
  await pass(1_000);
  open(note);
  type('Lend');
  const atOnce = session.state.status;

  await pass(299);
  const beforeSending = session.state.status;
  await pass(1_000);

  expect([atOnce, beforeSending]).toEqual([null, null]);
  expect(savedText(note.id)).toBe('Lend');
  expect(session.state.status).toBe('saved');
});

it('ZUS-05 AK4: with writing that goes on should change the status once instead of after every key', async () => {
  const note = createNote();
  await pass(1_000);
  open(note);
  const seen: unknown[] = [];
  const look = (): void => {
    if (seen.at(-1) !== session.state.status) seen.push(session.state.status);
  };

  for (const letter of 'a sentence of some length') {
    type(letter);
    look();
    await pass(90);
    look();
  }
  desk.end();
  await pass(1_000);
  look();

  expect(seen).toEqual([null, 'saving', 'saved']);
});

it('ZUS-05: with the page about to go should save at once what was typed a moment ago', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('Lend');

  desk.save();
  await pass(0);

  expect(savedText(note.id)).toBe('');
  await pass(50);
  expect(savedText(note.id)).toBe('Lend');
  expect(field.isOpen).toBe(true);
});

it('with a field that waits should take the caret back when asked to', () => {
  open(createNote(), { isWaiting: true });
  focused.mockClear();

  desk.resume();

  expect(focused).toHaveBeenCalledExactlyOnceWith('end');
});

it('UX 5.3: with a character kept back by the board should write it in the field that waits', () => {
  open(createNote(), { isWaiting: true });

  desk.insert(' ');

  expect(inserted).toHaveBeenCalledExactlyOnceWith(' ');
});

it('with no field open should lose a character without failing', () => {
  desk.insert(' ');

  expect(inserted).not.toHaveBeenCalled();
});

it('with someone writing should not move their caret when asked to resume', () => {
  open(createNote());
  focused.mockClear();

  desk.resume();

  expect(focused).not.toHaveBeenCalled();
});

it('ZFL-13 AK1: with undo after leaving should take back all that was typed in one go', async () => {
  const note = createNote();
  open(note);
  type('One');
  await pass(400);
  type(' two');
  desk.end();
  await pass();

  const action = session.undo();
  if (action?.type === 'text') desk.revertPhase(action.phase, 'undo');
  await pass();
  expect(savedText(note.id)).toBe('');
  const again = session.redo();
  if (again?.type === 'text') desk.revertPhase(again.phase, 'redo');
  await pass();

  expect(savedText(note.id)).toBe('One two');
});

it('ZFL-13 AK3: with writing taken back should select the object again and bring it into view', async () => {
  const note = createNote();
  open(note);
  type('One');
  desk.end();
  await pass();
  engine.select([]);
  engine.camera.ensureVisible.mockClear();

  const action = session.undo();
  if (action?.type === 'text') desk.revertPhase(action.phase, 'undo');

  expect(engine.state.selection).toEqual([note.id]);
  expect(engine.camera.ensureVisible).toHaveBeenCalledExactlyOnceWith(note.id);
});

it('ZUS-02 AK2: with a field that only waits should not claim that the person is writing', () => {
  const note = createNote();
  open(note, { isWaiting: true });
  expect(changed).toHaveBeenLastCalledWith(null);

  field.onStart();

  expect(changed).toHaveBeenLastCalledWith(note.id);
});

it('OBJ-01 AK4: with Enter in a note should leave the new line to the field', () => {
  open(createNote());

  expect(field.onKey('enter')).toBe(false);
});

it('with a note clicked should count as writing only from the first character on', () => {
  const note = createNote();

  open(note, { isWaiting: true });
  expect(engine.beginWriting).toHaveBeenLastCalledWith(note.id, 'text', { waits: true });
  expect(startWriting).not.toHaveBeenCalled();
  field.onStart();

  expect(startWriting).toHaveBeenCalledTimes(1);
});

it('with the person gone on to something else should leave the focus there', () => {
  open(createNote(), { keepsFocus: true });

  expect(focused).not.toHaveBeenCalled();
  expect(placed).toHaveBeenCalledExactlyOnceWith('end');
});

it('OBJ-01 AK4: with a key pressed before the field was there should do it in order', () => {
  open(createNote());
  vi.stubGlobal('KeyboardEvent', FakeKey);
  const event = new KeyboardEvent('keydown', { key: 'End' });
  vi.unstubAllGlobals();

  desk.adopt({
    text: '',
    anchor: 0,
    head: 0,
    held: [
      { type: 'key', event },
      { type: 'text', text: ' there' },
    ],
  });

  expect(stepped).toHaveBeenCalledExactlyOnceWith(event);
  expect(typedIn).toHaveBeenLastCalledWith(' there');
  expect(stepped.mock.invocationCallOrder[0]).toBeLessThan(
    typedIn.mock.invocationCallOrder.at(-1) ?? 0,
  );
});

it('OBJ-01 AK3: with words marked before the field was there should keep the mark', () => {
  open(createNote());

  desk.adopt({ text: 'one two', anchor: 7, head: 4, held: [] });

  expect(written).toHaveBeenCalledExactlyOnceWith('one two', { anchor: 7, head: 4 });
  expect(typedIn).not.toHaveBeenCalled();
});

it('ZUS-05 AK2: with the right to edit lost before the last characters were sent should keep them', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('Lend a ladder');

  server.board.changeRight(mira.account, 'view');
  await pass(100);
  desk.interrupt();
  await pass();

  expect(session.state.keptTexts.map(({ content }) => plainText(content))).toEqual([
    'Lend a ladder',
  ]);
});

it('OBJ-01 AK6: with text pasted before the field was there should not take it for typed signs', () => {
  open(createNote());
  const text = '- Milk\n\nTomorrow';

  desk.adopt({
    ...{ text, anchor: text.length, head: text.length, isPasted: true },
    held: [{ type: 'text', text: '- Bread', isPasted: true }],
  });

  expect(typedIn).not.toHaveBeenCalled();
  expect(written.mock.calls).toEqual([
    [text, { anchor: text.length, head: text.length }],
    ['- Bread', { anchor: 7, head: 7 }],
  ]);
});
