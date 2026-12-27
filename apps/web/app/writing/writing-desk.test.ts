import type { WritingSession } from '@zukumi/engine';
import {
  emptyTextField,
  kinds,
  limits,
  plainText,
  type BoardObject,
  type Id,
  type RichText,
  type WritableProps,
} from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { boardObject, FakeEngine } from '../board/test-support';
import type { BoardSession } from '../connection/board-session';
import {
  jonas,
  mira,
  newId,
  noteProps,
  openTab,
  pass,
  TestServer,
} from '../connection/test-support';
import type { TextFieldOptions, TextFormat } from './text-field';
import { typing } from './shared-text';
import { WritingDesk, type WritingStart } from './writing-desk';

const noText: RichText = { type: 'doc', content: [] };

let server: TestServer;
let session: BoardSession;
let engine: FakeEngine;
let desk: WritingDesk;
let field: TextFieldOptions & { isComposing: boolean; isOpen: boolean };
const focused = vi.fn();
const placed = vi.fn();
const stepped = vi.fn();
const typedIn = vi.fn();
const inserted = vi.fn();
const interrupted = vi.fn();
const changed = vi.fn();
const endWriting = vi.fn();
const startWriting = vi.fn();
const added = vi.fn();
const commanded = vi.fn();
const formatted = vi.fn();
const asked = vi.fn();
const checked = vi.fn();
let measuredWidth: number;
let isHidingNotes: boolean;

const written = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  measuredWidth = 100;
  isHidingNotes = false;
  server = new TestServer();
  const tab = await openTab(server);
  session = tab.session;
  await pass();
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.beginWriting.mockImplementation(
    () =>
      ({
        get frame() {
          return { measuredWidth };
        },
        setContent: () => ({ measuredWidth }),
        start: startWriting,
        end: endWriting,
      }) as unknown as WritingSession,
  );
  desk = new WritingDesk({
    engine,
    session,
    parent: {} as HTMLElement,
    isFixed: ({ props }) => props.locked,
    staysEmpty: () => isHidingNotes,
    openField: (options) => {
      field = { ...options, isComposing: false, isOpen: true };
      const opened = field;
      return {
        get isComposing() {
          return opened.isComposing;
        },
        focus: focused,
        place: placed,
        press: stepped,
        type: typedIn,
        refocus: vi.fn(),
        write: written,
        insert: inserted,
        run: commanded,
        destroy: () => {
          opened.isOpen = false;
        },
      };
    },
    labelFor: () => 'Note',
    changed,
    interrupted,
    formatted,
    asked,
    checked,
    added,
  });
  tab.events.changed.mockImplementation((ids) => {
    desk.boardChanged(ids);
  });
  return () => {
    vi.useRealTimers();
  };
});

function type(text: string): void {
  const { fragment } = field.document;
  fragment.doc?.transact(() => {
    const paragraph = fragment.get(0) as Y.XmlElement;
    const node = paragraph.get(0);
    if (node instanceof Y.XmlText) node.insert(node.length, text);
    else paragraph.insert(0, [new Y.XmlText(text)]);
  }, typing);
}

function removeLast(count: number): void {
  const { fragment } = field.document;
  fragment.doc?.transact(() => {
    const node = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
    node.delete(node.length - count, count);
  }, typing);
}

function erase(): void {
  const { fragment } = field.document;
  fragment.doc?.transact(() => {
    const paragraph = fragment.get(0) as Y.XmlElement;
    paragraph.delete(0, paragraph.length);
  }, typing);
}

function createNote(): BoardObject {
  const object = newId();
  session.perform({ operations: [{ op: 'create', object, kind: 'note', props: noteProps() }] });
  return session.view.get(object) as BoardObject;
}

function open(
  object: BoardObject,
  more: Partial<
    Pick<WritingStart, 'isDraft' | 'isInvitation' | 'isWaiting' | 'keepsFocus' | 'host'>
  > = {},
): void {
  desk.begin({ object, field: 'text', isDraft: false, caret: 'end', ...more });
}

const savedText = (id: Id): string => {
  const content = server.board.state.objects.get(id)?.texts.text?.content;
  return content === undefined ? '' : plainText(content);
};
const draftNote = () => boardObject('note', { author: null }, { id: newId() });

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

it('BRD-03 AK1: with a draft should put it on the board with the first character, in one step', async () => {
  const draft = draftNote();
  open(draft, { isDraft: true });
  await pass();
  expect(server.board.state.objects.size).toBe(0);

  type('H');
  await pass();

  expect(savedText(draft.id)).toBe('H');
  expect(server.board.entries).toHaveLength(1);
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
  expect(desk.isWriting).toBe(true);
});

it('OBJ-02 AK2: with a draft left empty should leave no trace', async () => {
  open(boardObject('text', {}, { id: newId() }), { isDraft: true });

  field.onKey('leave');
  await pass();

  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
  expect(server.board.entries).toHaveLength(0);
});

it('BRD-03 AK1: with the invitation left empty should let it lie on the board', () => {
  open(draftNote(), { isDraft: true, isInvitation: true });

  field.onKey('leave');

  expect(engine.setDraft).not.toHaveBeenCalledWith(null);
});

it('OBJ-02 AK2: with all characters of a free text deleted should remove it on leaving', async () => {
  const text = boardObject('text', {}, { id: newId() });
  open(text, { isDraft: true });
  type('a');
  await pass();
  erase();

  desk.end();
  await pass();

  expect(server.board.state.objects.has(text.id)).toBe(false);
});

it('OBJ-02 AK2: with text added by someone else meanwhile should keep the emptied free text', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const text = boardObject('text', {}, { id: newId() });
  const { id: object } = text;
  open(text, { isDraft: true });
  type('a');
  await pass();
  erase();
  await pass(400);
  field.isComposing = true;
  const theirs = other.session.view.get(object)?.texts.text ?? emptyTextField(object);
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Hi' }] }],
  };
  const { generation } = theirs;
  const update = textUpdateFrom(content, theirs);
  other.session.perform({
    operations: [{ op: 'text', object, field: 'text', generation, update }],
    texts: [{ object, field: 'text', content }],
  });
  await pass();

  desk.end();
  await pass();

  expect(savedText(object)).toBe('Hi');
  expect(session.view.get(object)).toBeDefined();
  expect(other.session.view.get(object)).toBeDefined();
  expect(session.state.overruled).toEqual([]);
});

it('OBJ-02 AK2: with undo after leaving an emptied free text should bring it back', async () => {
  const text = boardObject('text', {}, { id: newId() });
  open(text, { isDraft: true });
  type('a');
  await pass();
  erase();
  desk.end();
  await pass();

  session.undo();
  await pass();

  expect(server.board.state.objects.has(text.id)).toBe(true);
});

it('OBJ-02 AK1: with free text growing should save its width without a step for undo', async () => {
  const text = boardObject('text', {}, { id: newId() });
  open(text, { isDraft: true });
  measuredWidth = 321;
  type('Hello');
  await pass();
  desk.end();
  expect(server.board.state.objects.get(text.id)?.props).toMatchObject({ width: 321 });

  session.undo();
  await pass();

  expect(server.board.state.objects.has(text.id)).toBe(false);
});

it('NOT-05 AK1: with Tab in a note should create the next one with the same look', async () => {
  const object = newId();
  const labels = { [`labels/${newId()}`]: 'Food', [`labels/${newId()}`]: 'Drinks' };
  const props = noteProps({ color: 'mint', format: 'wide', scale: 1.4, ...labels });
  session.perform({ operations: [{ op: 'create', object, kind: 'note', props }] });
  open(session.view.get(object) as BoardObject);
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

it('ZUS-05 AK2: with a text refused should show what is saved, keep the own one and save what comes next', async () => {
  const note = createNote();
  open(note);
  type('One');
  await pass(400);
  type('x'.repeat(limits.textCharacters));
  await pass(400);

  expect(plainText(field.document.content)).toBe('One');
  expect(field.isOpen).toBe(true);
  expect(session.state.keptTexts).toMatchObject([
    { object: note.id, field: 'text', cause: 'limit_reached' },
  ]);
  expect(plainText(session.state.keptTexts[0]?.content ?? noText)).toHaveLength(
    limits.textCharacters + 3,
  );
  type(' two');
  await pass(400);

  expect(savedText(note.id)).toBe('One two');
  expect(session.state.keptTexts).toHaveLength(1);
  expect(interrupted).not.toHaveBeenCalled();
});

it('ZUS-05 AK2: with more typed before the refusal arrives should keep that as well', async () => {
  const note = createNote();
  open(note);
  // Shifts the saving against the rhythm of the simulated network.
  await pass(5);
  type('x'.repeat(limits.textCharacters + 1));
  await pass(301);
  type(' and more');

  await pass(100);

  expect(plainText(session.state.keptTexts[0]?.content ?? noText)).toMatch(/x and more$/);
  expect(session.state.keptTexts).toHaveLength(1);
  expect(plainText(field.document.content)).toBe('');
});

it('OBJ-01 AK2, ZUS-05 AK2: with a refusal during a composition should wait until it has ended', async () => {
  const note = createNote();
  open(note);
  type('x'.repeat(limits.textCharacters + 1));
  field.isComposing = true;
  const composing = field;
  await pass(500);
  expect(composing.isOpen).toBe(true);

  composing.isComposing = false;
  composing.onComposed();

  expect(composing.isOpen).toBe(false);
  expect(field.isOpen).toBe(true);
  expect(plainText(field.document.content)).toBe('');
});

it('with an earlier kept text of the same note should not take it for a new refusal', async () => {
  const note = createNote();
  await pass();
  session.keepText({ object: note.id, field: 'text', content: noText }, 'changed');
  open(note);
  const opened = field;
  type('One');

  await pass(400);

  expect(opened.isOpen).toBe(true);
  expect(savedText(note.id)).toBe('One');
});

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
  const theirs = other.session.view.get(note.id)?.texts.text ?? emptyTextField(note.id);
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

it('BRD-03 AK1: with Tab in the invitation should leave the key to the page', () => {
  open(draftNote(), { isDraft: true, isInvitation: true });

  expect(field.onKey('next_right')).toBe(false);
  expect(session.view.size).toBe(0);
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
  const theirs = other.session.view.get(note.id)?.texts.text ?? emptyTextField(note.id);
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
  isHidingNotes = true;

  erase();
  await pass(400);
  const meanwhile = savedText(note.id);
  type('Bread');
  await pass(400);

  expect([meanwhile, savedText(note.id)]).toEqual(['Salad', 'Bread']);
});

it('WRK-04 AK8: with everything deleted and the field closed during a round should save the empty text', async () => {
  const note = createNote();
  await pass();
  open(note);
  type('Salad');
  await pass(400);
  isHidingNotes = true;

  erase();
  desk.end();
  await pass();

  expect(savedText(note.id)).toBe('');
});

it('with a draft should have nothing to move', () => {
  const draft = draftNote();
  open(draft, { isDraft: true });

  expect(desk.moveOn(mira.account)).toBe(false);
  expect(desk.object).toBe(draft.id);
});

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
    [`rows/${row}`]: { rank: 'V00000', height: 44 },
    [`columns/${column}`]: { rank: 'V00000', width: 160 },
  };
  session.perform({ operations: [{ op: 'create', object, kind: 'table', props }] });
  return session.view.get(object) as BoardObject;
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

function createTopic(): BoardObject {
  const object = newId();
  const props = { ...kinds.mindmap_node.defaults(), x: 0, y: 0, order: 'V00000' };
  session.perform({ operations: [{ op: 'create', object, kind: 'mindmap_node', props }] });
  return session.view.get(object) as BoardObject;
}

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

it('OBJ-01 AK4: with Enter in a note should leave the new line to the field', () => {
  open(createNote());

  expect(field.onKey('enter')).toBe(false);
});

it('with an object that has no text should not open a field', () => {
  open(createTable());

  expect(engine.beginWriting).not.toHaveBeenCalled();
  expect(desk.object).toBeNull();
});

it('with a note clicked should count as writing only from the first character on', () => {
  const note = createNote();

  open(note, { isWaiting: true });
  expect(engine.beginWriting).toHaveBeenLastCalledWith(note.id, 'text', { waits: true });
  expect(startWriting).not.toHaveBeenCalled();
  field.onStart();

  expect(startWriting).toHaveBeenCalledTimes(1);
});

const richText = (text: string): RichText => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const endsOfKept = () =>
  session.state.keptTexts.map(({ content }) => plainText(content).replace(/^[xz]+/, ''));

function replaceText(by: BoardSession, object: Id, text: string): void {
  const current = by.view.get(object)?.texts.text ?? emptyTextField(object);
  const { generation } = current;
  const content = richText(text);
  const update = textUpdateFrom(content, current);
  by.perform({
    operations: [{ op: 'text', object, field: 'text', generation, update }],
    texts: [{ object, field: 'text', content }],
  });
}

it('ZUS-05 AK2: with a second thought refused as well should keep both', async () => {
  const note = createNote();
  open(note);
  type('x'.repeat(limits.textCharacters - 5));
  await pass(1_000);

  type('FIRST THOUGHT');
  await pass(1_000);
  type('SECOND THOUGHT');
  await pass(1_000);

  expect(endsOfKept()).toEqual(['FIRST THOUGHT', 'SECOND THOUGHT']);
  expect(savedText(note.id)).toHaveLength(limits.textCharacters - 5);
});

it('ZUS-05 AK2: with a text kept earlier should not lose it to a new refusal in the same note', async () => {
  const note = createNote();
  await pass();
  session.keepText({ object: note.id, field: 'text', content: richText('Yesterday') }, 'changed');
  open(note);

  type('z'.repeat(limits.textCharacters + 1));
  await pass(1_000);

  expect(session.state.keptTexts).toHaveLength(2);
  expect(plainText(session.state.keptTexts[0]?.content ?? noText)).toBe('Yesterday');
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

it('ZUS-05 AK2: with a typing mistake corrected before the refusal arrives should keep the text once', async () => {
  const note = createNote();
  open(note);
  // Shifts the saving against the rhythm of the simulated network.
  await pass(5);
  type(`${'x'.repeat(limits.textCharacters)}Helo`);
  await pass(301);
  removeLast(1);
  type('lo');

  await pass(1_000);

  expect(endsOfKept()).toEqual(['Hello']);
});

it('OBJ-01 AK2, ZUS-05 AK2: with more composed after a refusal should keep all of it once', async () => {
  const note = createNote();
  open(note);
  type(`${'x'.repeat(limits.textCharacters)}One`);
  field.isComposing = true;
  const composing = field;
  await pass(500);
  removeLast(1);
  type('ce more');
  await pass(500);

  composing.isComposing = false;
  composing.onComposed();
  await pass(500);

  expect(endsOfKept()).toEqual(['Once more']);
  expect(plainText(field.document.content)).toBe('');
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

it('BAR-02 AK1: with the field in the list should save there while the canvas goes on drawing', async () => {
  const note = createNote();
  const element = {} as HTMLElement;
  open(note, { host: { element, next: vi.fn(), left: vi.fn() } });

  type('Leim');
  desk.end();
  await pass();

  expect(field).toMatchObject({ parent: element, isInFlow: true });
  expect(engine.beginWriting).toHaveBeenLastCalledWith(note.id, 'text', { waits: true });
  expect(savedText(note.id)).toBe('Leim');
});

it('BAR-02 AK1: with Tab in the list should leave the key to the browser', () => {
  open(createNote(), { host: { element: {} as HTMLElement, next: vi.fn(), left: vi.fn() } });

  expect(field.onKey('next_right')).toBe(false);
  expect(desk.isWriting).toBe(true);
});

it('BAR-02 AK1: with Escape in the list should end writing there, not lead to the canvas', () => {
  const left = vi.fn();
  open(createNote(), { host: { element: {} as HTMLElement, next: vi.fn(), left } });

  field.onKey('leave');

  expect(desk.isWriting).toBe(false);
  expect(left).toHaveBeenCalledOnce();
  expect(engine.focus).not.toHaveBeenCalled();
});

it('BAR-02 AK1: with Ctrl+Enter in the list should ask for another note there', () => {
  const next = vi.fn();
  open(createNote(), { host: { element: {} as HTMLElement, next, left: vi.fn() } });
  type('Leim');

  field.onKey('next_below');

  expect(next).toHaveBeenCalledOnce();
  expect(desk.isWriting).toBe(false);
});

it('BAR-02, ZUS-05 AK2: with somebody else deleting the note should keep the text and not count as finished', async () => {
  const note = createNote();
  const left = vi.fn();
  open(note, { host: { element: {} as HTMLElement, next: vi.fn(), left } });
  type('Leim');

  session.perform({ operations: [{ op: 'delete', object: note.id }] });
  desk.boardChanged(new Set([note.id]));
  await pass();

  expect(desk.isWriting).toBe(false);
  expect(session.state.keptTexts).toHaveLength(1);
  expect(interrupted).toHaveBeenCalledOnce();
  expect(left).not.toHaveBeenCalled();
});

it('with the person gone on to something else should leave the focus there', () => {
  open(createNote(), { keepsFocus: true });

  expect(focused).not.toHaveBeenCalled();
  expect(placed).toHaveBeenCalledExactlyOnceWith('end');
});

it('OBJ-01 AK4: with a key pressed before the field was there should do it in order', () => {
  open(createNote());
  const event = { key: 'End' } as KeyboardEvent;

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

const format: TextFormat = {
  look: { switches: ['bold'], color: null, link: null, list: null },
  marked: null,
};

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
    ?.texts.text?.content.content.map(({ attrs }) => attrs?.checked);

async function createList(): Promise<BoardObject> {
  const note = createNote();
  const field = emptyTextField(note.id);
  const update = textUpdateFrom(shopping, field);
  session.perform({
    operations: [{ op: 'text', object: note.id, field: 'text', generation: note.id, update }],
  });
  await pass();
  return note;
}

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

const captionId = newId();
const captionPlace = { at: 0.25, offset: 0 };
const captionName = `captions/${captionId}`;
const captionField = `caption/${captionId}`;

/** A connector on the board, and the same with a place for a text that nobody has written yet. */
function createConnector(): { connector: BoardObject; draft: BoardObject } {
  const object = newId();
  const props = { ...kinds.connector.defaults(), x: 0, y: 0, order: 'V00000' } as const;
  session.perform({ operations: [{ op: 'create', object, kind: 'connector', props }] });
  const connector = session.view.get(object) as BoardObject;
  const placed = { ...connector.props, [captionName]: captionPlace };
  return { connector, draft: { ...connector, props: placed } as BoardObject };
}
const beginCaption = (object: BoardObject, isDraft: boolean): void => {
  desk.begin({ object, field: captionField, isDraft, caret: 'end' });
};
const savedOn = ({ id }: BoardObject) => {
  const { props, texts } = server.board.state.objects.get(id) ?? {};
  const content = texts?.[captionField]?.content;
  return {
    place: (props as Record<string, unknown> | undefined)?.[captionName] ?? null,
    text: content === undefined ? null : plainText(content),
  };
};
/** The text is on the board, and its field is closed. */
async function writeCaption(text: string): Promise<BoardObject> {
  const { connector, draft } = createConnector();
  beginCaption(draft, true);
  type(text);
  await pass();
  desk.end();
  await pass();
  return connector;
}

it('OBJ-04 AK18: with a new text on a connector should save its place with the first character', async () => {
  const { connector, draft } = createConnector();
  beginCaption(draft, true);
  await pass();
  const before = savedOn(connector);

  type('Y');
  await pass();

  expect(before).toEqual({ place: null, text: null });
  expect(savedOn(connector)).toEqual({ place: captionPlace, text: 'Y' });
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it('OBJ-04 AK18: with a new text left empty should leave the connector as it was', async () => {
  const { connector, draft } = createConnector();
  await pass();
  const { length } = server.board.entries;
  beginCaption(draft, true);

  desk.end();
  await pass();

  expect(server.board.entries).toHaveLength(length);
  expect(savedOn(connector)).toEqual({ place: null, text: null });
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it('OBJ-04 AK18: with a new text taken back and repeated should come and go as a whole', async () => {
  const connector = await writeCaption('Yes');

  session.undo();
  await pass();
  const undone = savedOn(connector);
  session.redo();
  await pass();

  expect(undone).toEqual({ place: null, text: null });
  expect(savedOn(connector)).toEqual({ place: captionPlace, text: 'Yes' });
});

it('OBJ-04 AK18: with all characters of a text on a connector deleted should remove it on leaving', async () => {
  const connector = await writeCaption('Yes');
  beginCaption(session.view.get(connector.id) as BoardObject, false);
  erase();

  desk.end();
  await pass();

  expect(savedOn(connector)).toEqual({ place: null, text: null });
});

it('OBJ-04 AK22: with a connector changed by someone else should show that around a new text', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { connector, draft } = createConnector();
  await pass();
  beginCaption(draft, true);

  other.session.perform({
    operations: [{ op: 'set', object: connector.id, props: { color: 'brick' } }],
  });
  await pass();

  expect(engine.setDraft.mock.lastCall?.[0]?.props).toMatchObject({
    color: 'brick',
    [captionName]: captionPlace,
  });
});

it('OBJ-04 AK22: with two people writing new texts on a connector should keep both', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { connector, draft } = createConnector();
  await pass();
  beginCaption(draft, true);
  type('Yes');
  const theirs = newId();
  const { id: object } = connector;
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'No' }] }],
  };
  other.session.perform({
    operations: [
      { op: 'set', object, props: { [`captions/${theirs}`]: { at: 0.75, offset: 0 } } },
      {
        op: 'text',
        object,
        field: `caption/${theirs}`,
        generation: object,
        update: textUpdateFrom(content, emptyTextField(object)),
      },
    ],
  });

  await pass();

  const texts = server.board.state.objects.get(object)?.texts ?? {};
  expect(savedOn(connector).text).toBe('Yes');
  expect(plainText(texts[`caption/${theirs}`]?.content ?? noText)).toBe('No');
});

it('OBJ-04 AK22, ZUS-05 AK2: with the connector deleted before the first character should keep the text', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { connector, draft } = createConnector();
  await pass();
  beginCaption(draft, true);
  other.session.perform({ operations: [{ op: 'delete', object: connector.id }] });
  await pass();

  type('Yes');
  await pass();

  expect(session.state.keptTexts.map(({ content }) => plainText(content))).toEqual(['Yes']);
});
