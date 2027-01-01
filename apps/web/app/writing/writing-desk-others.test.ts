import {
  emptyTextField,
  limits,
  plainText,
  restoreOperations,
  type BoardObject,
} from '@zukumi/model';
import { newTextField } from '@zukumi/model/text';
import { beforeEach, expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { jonas, newId, openTab, pass } from '../connection/test-support';
import {
  server,
  session,
  desk,
  surroundings,
  noText,
  onBoard,
  removeLast,
  field,
  interrupted,
  prepareDesk,
  type,
  createNote,
  open,
  savedText,
  endsOfKept,
  replaceText,
} from './test-support';

beforeEach(prepareDesk);

it('OBJ-10: with the note locked by someone else while writing should stop and say so', async () => {
  const note = createNote();
  await pass();
  open(note);
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();

  other.session.perform({ operations: [{ op: 'set', object: note.id, props: { locked: true } }] });
  await pass();

  expect(field.isOpen).toBe(false);
  expect(interrupted).toHaveBeenCalledTimes(1);
});

it('ZUS-01 AK4: with the note deleted by someone else should close, keep the text and say so', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote();
  await pass();
  open(note);
  type('Important');
  await pass(400);

  other.session.perform({ operations: [{ op: 'delete', object: note.id }] });
  await pass();

  expect(field.isOpen).toBe(false);
  expect(interrupted).toHaveBeenCalledTimes(1);
  expect(session.state.keptTexts).toHaveLength(1);
  expect(session.state.keptTexts[0]).toMatchObject({ object: note.id, cause: 'deleted' });
});

it('OBJ-01 AK2: with an input method composing should wait with news from others', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const note = createNote();
  await pass();
  open(note);
  field.isComposing = true;
  const theirs = other.session.view.get(note.id)?.texts['text'] ?? emptyTextField(note.id);
  const { textUpdateFrom } = await import('@zukumi/model/text');
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Hi' }] }],
  };
  const { id: object } = note;
  other.session.perform({
    operations: [
      {
        op: 'text',
        object,
        field: 'text',
        generation: theirs.generation,
        update: textUpdateFrom(content, theirs),
      },
    ],
    texts: [{ object, field: 'text', content }],
  });
  await pass();
  expect(plainText(field.document.content)).toBe('');

  field.isComposing = false;
  field.onComposed();

  expect(plainText(field.document.content)).toBe('Hi');
});

it('ZUS-05 AK2: with the whole text replaced while letters are not sent yet should keep the own ones', async () => {
  const note = createNote();
  open(note);
  type('Agenda: ');
  await pass(1_000);
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();

  replaceText(other.session, note.id, 'Taken over');
  type('bring chairs');
  await pass(3_000);

  expect(savedText(note.id)).toBe('Taken over');
  expect(endsOfKept()).toEqual(['Agenda: bring chairs']);
  expect(plainText(field.document.content)).toBe(savedText(note.id));
});

it('ZUS-05 AK2: with the whole text replaced while offline should keep the own one and what follows', async () => {
  const note = createNote();
  open(note);
  await pass();
  type('My idea');
  server.disconnect();
  // The next attempt to connect comes after the other person is done.
  await pass(500);
  server.isReachable = true;
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  replaceText(other.session, note.id, 'Taken over');
  await pass();
  server.latency = 400;
  session.reconnect();
  // The other text has arrived, the answer to the own one has not.
  await pass(450);

  type(', my answer');
  await pass(3_000);

  expect(endsOfKept()).toEqual(['My idea', 'Taken over, my answer']);
  expect(plainText(field.document.content)).toBe('Taken over');
});

/** Brings the board back as it was then. */
function restoreVersion(objects: readonly BoardObject[]): void {
  const operations = restoreOperations(server.board.state, objects, {
    hidden: new Set(),
    newText: (_object, _field, content) => newTextField(newId(), content),
  });
  server.board.change(0, operations);
}

it.each([
  ['is sent', 450],
  ['is still in the field', 600],
])(
  'SVE-03 AK2, ZUS-05 AK2: with an earlier text refused after a version came back should save what follows while it %s',
  async (_place, untilTyped) => {
    const note = createNote();
    open(note);
    type('Agenda');
    await pass(1_000);
    const version = [...server.board.state.objects.values()];
    type(' for Monday');
    await pass(1_000);
    type(', my idea');
    server.disconnect();
    await pass(500);
    restoreVersion(version);
    server.isReachable = true;
    server.latency = 400;
    session.reconnect();
    // The version has arrived, the answer to the own text has not.
    await pass(untilTyped);
    const [shown, kept] = [plainText(field.document.content), endsOfKept()];

    type(', my answer');
    await pass(3_000);

    expect([shown, kept]).toEqual(['Agenda', []]);
    expect(savedText(note.id)).toBe('Agenda, my answer');
    expect(plainText(field.document.content)).toBe('Agenda, my answer');
    expect(endsOfKept()).toEqual(['Agenda for Monday, my idea']);
  },
);

it('ZUS-05 AK2: with a text replaced in one new note should still keep a refused text of another', async () => {
  const replaced = createNote();
  open(replaced);
  type('Agenda: ');
  await pass(1_000);
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  replaceText(other.session, replaced.id, 'Taken over');
  type('bring chairs');
  await pass(3_000);
  const note = createNote();
  await pass();
  open(note);

  type(`${'x'.repeat(limits.textCharacters)}IMPORTANT`);
  await pass(1_000);

  expect(endsOfKept()).toEqual(['Agenda: bring chairs', 'IMPORTANT']);
});

/** Takes back or repeats the latest step of the board. */
function revert(direction: 'undo' | 'redo'): void {
  const action = session[direction]();
  if (action?.type === 'text') desk.revertPhase(action.phase, direction);
}

it('ZFL-13 AK2: with a deletion and then the writing before it taken back should leave nothing', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('abc');
  desk.end();
  open(onBoard(note.id));
  removeLast(1);
  desk.end();
  await pass();

  revert('undo');
  const afterFirst = plainText(onBoard(note.id).texts['text']?.content ?? noText);
  revert('undo');
  const afterSecond = plainText(onBoard(note.id).texts['text']?.content ?? noText);
  revert('redo');
  revert('redo');
  await pass();

  expect([afterFirst, afterSecond]).toEqual(['abc', '']);
  expect(savedText(note.id)).toBe('ab');
});

it('OBJ-02 AK1: with free text of two people grown at the same time should save its whole width on leaving', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const text = boardObject('text', {}, { id: newId() });
  open(text, { isDraft: true });
  type('Hello');
  await pass(400);
  other.session.perform({
    operations: [{ op: 'set', object: text.id, props: { width: 120 } }],
  });
  await pass();
  // The canvas measures what both have written.
  surroundings.measuredWidth = 321;

  desk.end();
  await pass();

  expect(server.board.state.objects.get(text.id)?.props).toMatchObject({ width: 321 });
});
