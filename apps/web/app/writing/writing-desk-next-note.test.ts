import { emptyTextField, kinds } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { jonas, mira, newId, noteProps, openTab, pass } from '../connection/test-support';
import {
  server,
  session,
  engine,
  desk,
  field,
  surroundings,
  added,
  prepareDesk,
  type,
  erase,
  onBoard,
  createNote,
  open,
  savedText,
  draftNote,
} from './test-support';

beforeEach(prepareDesk);

it('NOT-05 AK1: with Tab in a note should create the next one with the same look', async () => {
  const object = newId();
  const labels = { [`labels/${newId()}`]: 'Food', [`labels/${newId()}`]: 'Drinks' };
  const props = noteProps({ color: 'mint', format: 'wide', scale: 1.4, ...labels });
  session.perform({ operations: [{ op: 'create', object, kind: 'note', props }] });
  open(onBoard(object));
  type('One');
  engine.nextNotePlace.mockReturnValue({ x: 220, y: 0 });

  field.onKey('next_right');
  await pass();

  expect(engine.nextNotePlace).toHaveBeenCalledWith(object, 'right');
  const next = [...server.board.state.objects.values()].find(({ id }) => id !== object);
  const look = { color: 'mint', format: 'wide', scale: 1.4, ...labels };
  expect(next?.props).toMatchObject({ x: 220, ...look });
  expect(desk.object).toBe(next?.id);
  expect(desk.isWriting).toBe(true);
});

it('NOT-05 AK1: with Ctrl and Enter in a note should create the next one below', async () => {
  const note = createNote();
  open(note);
  type('One');
  engine.nextNotePlace.mockReturnValue({ x: 0, y: 220 });

  field.onKey('next_below');
  await pass();

  expect(engine.nextNotePlace).toHaveBeenCalledWith(note.id, 'below');
  const next = [...server.board.state.objects.values()].find(({ id }) => id !== note.id);
  expect(next?.props).toMatchObject({ x: 0, y: 220 });
  expect(desk.object).toBe(next?.id);
});

it.each([
  ['inside the frame should belong to it', { x: 220, y: 0 }, true],
  ['outside of the frame should belong to nothing', { x: 5_000, y: 0 }, false],
])('NOT-05 AK2, OBJ-05 AK1: with the next note %s', async (_name, place, isHeld) => {
  const frame = newId();
  const area = {
    ...kinds.frame.defaults(),
    x: -50,
    y: -50,
    width: 1_000,
    height: 800,
    order: 'U00000',
  };
  session.perform({ operations: [{ op: 'create', object: frame, kind: 'frame', props: area }] });
  const note = createNote();
  open(note);
  type('One');
  engine.nextNotePlace.mockReturnValue(place);

  field.onKey('next_right');
  await pass();

  const next = server.board.state.objects.get(desk.object ?? '');
  expect(next?.kind).toBe('note');
  expect(next?.props.parent).toBe(isHeld ? frame : null);
});

it('BAR-05 AK1: with the next note created while writing should pass it on to be announced', () => {
  const note = createNote();
  open(note);
  type('One');
  engine.nextNotePlace.mockReturnValue({ x: 220, y: 0 });

  field.onKey('next_right');

  const object = desk.object;
  expect(added).toHaveBeenCalledExactlyOnceWith([
    expect.objectContaining({ op: 'create', object, kind: 'note' }),
  ]);
});

it('NOT-05 AK1: with Tab in an empty note should do nothing', () => {
  const note = createNote();
  open(note);

  field.onKey('next_right');

  expect(session.view.size).toBe(1);
  expect(desk.object).toBe(note.id);
});

it('with Tab in a free text should leave it and move the focus on', () => {
  open(boardObject('text', {}, { id: newId() }));

  field.onKey('next_right');

  expect(desk.object).toBeNull();
  expect(engine.run).toHaveBeenLastCalledWith({ type: 'focus_next' });
});

it.each([
  ['Tab', 'next_right', 'right'],
  ['Ctrl and Enter', 'next_below', 'bottom'],
] as const)('OBJ-04 AK8: with %s in a shape should go on with the next one', (_key, key, side) => {
  const shape = boardObject('shape', {}, { id: newId() });
  open(shape);

  field.onKey(key);

  expect(desk.object).toBeNull();
  expect(engine.select).toHaveBeenLastCalledWith([shape.id]);
  expect(engine.run).toHaveBeenLastCalledWith({ type: 'follow', side });
});

it('NOT-05 AK1: with Tab right after the first characters should save them and lead on', async () => {
  const draft = draftNote();
  open(draft, { isDraft: true, isInvitation: true });
  type('One');
  engine.nextNotePlace.mockReturnValue({ x: 220, y: 0 });

  expect(field.onKey('next_right')).toBe(true);
  await pass();

  expect(savedText(draft.id)).toBe('One');
  expect(server.board.state.objects.size).toBe(2);
});

it('with an own empty note that can no longer be changed should take its place with a new one', async () => {
  const note = createNote();
  await pass();
  open(note);

  const stays = desk.moveOn(mira.account);
  type('hidden');
  await pass();

  const next = desk.object ?? '';
  expect(stays).toBe(false);
  expect(next).not.toBe(note.id);
  expect(session.view.get(note.id)).toBeUndefined();
  expect(session.view.get(next)?.props).toMatchObject({ x: note.props.x, y: note.props.y });
});

it('with text added to the own empty note meanwhile should keep it when moving on', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const note = createNote();
  await pass();
  open(note);
  field.isComposing = true;
  const theirs = other.session.view.get(note.id)?.texts['text'] ?? emptyTextField(note.id);
  const { generation } = theirs;
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Hi' }] }],
  };
  const update = textUpdateFrom(content, theirs);
  other.session.perform({
    operations: [{ op: 'text', object: note.id, field: 'text', generation, update }],
    texts: [{ object: note.id, field: 'text', content }],
  });
  await pass();

  desk.moveOn(mira.account);
  await pass();

  expect(savedText(note.id)).toBe('Hi');
  expect(session.view.get(note.id)).toBeDefined();
});

it('with a written note that can no longer be changed should leave it and go on beside it', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('open');
  await pass(400);

  const stays = desk.moveOn(mira.account);

  expect(stays).toBe(true);
  expect(savedText(note.id)).toBe('open');
  expect(engine.nextNotePlace).toHaveBeenCalledWith(note.id, 'right');
  expect(desk.object).not.toBe(note.id);
});

it('with an empty note of somebody else should leave it where it is', async () => {
  const note = createNote();
  await pass();
  open(note);

  const stays = desk.moveOn(jonas.account);

  expect(stays).toBe(true);
  expect(session.view.get(note.id)).toBeDefined();
});

it('WRK-04 AK8: with a field only waiting in an empty note should close it', async () => {
  const note = createNote();
  await pass();
  open(note, { isWaiting: true });

  const stays = desk.moveOn(mira.account);

  expect([stays, desk.object]).toEqual([false, null]);
  expect(session.view.get(note.id)).toBeDefined();
});

it('WRK-04 AK8: with everything deleted during a round should save it only with the new text', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('Salad');
  await pass(400);
  surroundings.isHidingNotes = true;

  erase();
  await pass(400);
  const meanwhile = savedText(note.id);
  type('Bread');
  await pass(400);

  expect([meanwhile, savedText(note.id)]).toEqual(['Salad', 'Bread']);
});

it('WRK-04 AK8: with everything deleted and then another colour during a round should wait for the new text', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('Salad');
  await pass(400);
  surroundings.isHidingNotes = true;

  erase();
  desk.beginStep();
  session.perform({ operations: [{ op: 'set', object: note.id, props: { color: 'mint' } }] });
  await pass(400);
  const meanwhile = savedText(note.id);
  type('Bread');
  await pass(400);

  expect([meanwhile, savedText(note.id)]).toEqual(['Salad', 'Bread']);
  expect(onBoard(note.id).props).toMatchObject({ color: 'mint' });
});

it('WRK-04 AK8: with everything deleted and the field closed during a round should save the empty text', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('Salad');
  await pass(400);
  surroundings.isHidingNotes = true;

  erase();
  desk.end();
  await pass();

  expect(savedText(note.id)).toBe('');
});
