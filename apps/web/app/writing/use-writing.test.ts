import type { EngineState } from '@zukumi/engine';
import { emptyTextField, type BoardObject, type Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi, type Mocked } from 'vitest';
import { computed, effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import type { Desk } from '../board/desk';
import { boardObject, FakeEngine, withTexts } from '../board/test-support';
import type { BoardSession } from '../connection/board-session';
import { newId } from '../connection/test-support';
import type { EarlyKeys } from '../keyboard/early-keys';
import type { AskAgain } from '../loading/retry';
import type { Templates } from '../toolbar/templates';
import { draftOf, type BegunText } from './begun-texts';
import type { StartedText, StartFieldOptions } from './start-field';
import { useWriting } from './use-writing';
import { WritingDesk, type WritingDeskOptions, type WritingStart } from './writing-desk';

vi.mock(import('./text-field'), () => ({ openTextField: vi.fn() }));
/** What somebody has typed before the full field was there, `null` in the middle of a character. */
const typed = shallowRef<StartedText | null>(null);
/** What somebody has pressed between leaving that text and the full field. */
let pressed: KeyboardEvent[] = [];
const startOptions: StartFieldOptions[] = [];
const closed = vi.fn();
const focused = vi.fn();
vi.mock(import('./start-field'), () => ({
  openStartField: (options) => {
    startOptions.push(options);
    return {
      hasFocus: true,
      written: typed.value?.text ?? '',
      focus: focused,
      rest: vi.fn(),
      take: () => typed.value,
      close: closed,
    };
  },
  listenForObject: () => ({ close: () => pressed }),
}));
vi.mock(import('./writing-desk'), { spy: true });

let scope: EffectScope;
let engine: FakeEngine;
let objects: Map<Id, BoardObject>;
let session: { isUntouched: boolean };
let engineState: ReturnType<typeof shallowRef<EngineState | null>>;
let mayEdit: ReturnType<typeof shallowRef<boolean>>;
let continuesChosen: ReturnType<typeof shallowRef<boolean>>;
let writing: ReturnType<typeof useWriting>;
let note: BoardObject;
/** What the tool for notes creates: neither place nor author. */
const look = { format: 'normal', scale: 1, color: 'straw' };
const begin = vi.fn<(start: WritingStart) => void>();
const end = vi.fn();
const resume = vi.fn();
const interrupt = vi.fn();
const adopt = vi.fn<(text: StartedText) => void>();
const askAgain = vi.fn<AskAgain>();
/** What a reload has left. */
let begun: readonly BegunText[];
const writeBegun = vi.fn<(texts: readonly BegunText[]) => void>();
const keepText = vi.fn();
const nothing: StartedText = { text: '', anchor: 0, head: 0, held: [] };
const hello: StartedText = { text: 'Hello', anchor: 5, head: 5, held: [] };
const invited = vi.fn();
/** Pressed while the board was loading. */
let earlyKeys: Mocked<EarlyKeys>;
const beginBeside = vi.fn();
const divertedFromEmpty = vi.fn();
let isHidingNotes: boolean;
/** The object of the open field and whether someone writes in it. */
let opened: { object: Id | null; isWriting: boolean };

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('document', { activeElement: null, body: {}, querySelector: () => null });
  opened = { object: null, isWriting: false };
  begun = [];
  earlyKeys = {
    text: '',
    replay: vi.fn<EarlyKeys['replay']>(() => Promise.resolve()),
    clear: vi.fn<EarlyKeys['clear']>(),
    close: vi.fn<EarlyKeys['close']>(),
  };
  typed.value = nothing;
  pressed = [];
  startOptions.length = 0;
  isHidingNotes = false;
  const { prototype } = WritingDesk;
  vi.spyOn(prototype, 'begin').mockImplementation((start) => {
    opened = { object: start.object.id, isWriting: start.isWaiting !== true };
    begin(start);
  });
  vi.spyOn(prototype, 'end').mockImplementation(() => {
    opened = { object: null, isWriting: false };
    end();
  });
  vi.spyOn(prototype, 'adopt').mockImplementation(adopt);
  vi.spyOn(prototype, 'beginBeside').mockImplementation(beginBeside);
  vi.spyOn(prototype, 'resume').mockImplementation(resume);
  vi.spyOn(prototype, 'interrupt').mockImplementation(interrupt);
  vi.spyOn(prototype, 'boardChanged').mockImplementation(() => undefined);
  vi.spyOn(prototype, 'object', 'get').mockImplementation(() => opened.object);
  vi.spyOn(prototype, 'isWriting', 'get').mockImplementation(() => opened.isWriting);
  note = boardObject('note', {}, { id: newId() });
  objects = new Map([[note.id, note]]);
  session = { isUntouched: false };
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.freePlace.mockReturnValue({ x: 10, y: 20 });
  engineState = shallowRef<EngineState | null>(engine.state);
  mayEdit = shallowRef(true);
  continuesChosen = shallowRef(true);
  scope = effectScope();
  writing = scope.run(() =>
    useWriting({
      parent: shallowRef({} as HTMLElement),
      begun: { read: () => begun, write: writeBegun },
      earlyKeys: {
        get text() {
          return earlyKeys.text;
        },
        replay: () => earlyKeys.replay(),
        clear: () => {
          earlyKeys.clear();
        },
        close: () => {
          earlyKeys.close();
        },
      },
      engineState: engineState as Parameters<typeof useWriting>[0]['engineState'],
      mayEdit: computed(() => mayEdit.value === true),
      continuesChosen: computed(() => continuesChosen.value === true),
      templates: () => ({ note: { kind: 'note', props: look } }) as unknown as Templates,
      nameOf: () => 'Note',
      isFixed: ({ props }) => props.locked,
      staysEmpty: () => isHidingNotes,
      divertedFromEmpty,
      invited,
      interrupted: vi.fn(),
      asked: vi.fn(),
      checked: vi.fn(),
      added: vi.fn(),
      askAgain,
    }),
  ) as ReturnType<typeof useWriting>;
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function prepare(): Promise<void> {
  const view = {
    get: (id: Id) => objects.get(id),
    get size() {
      return objects.size;
    },
  };
  const board = { ...session, view, keepText } as unknown as BoardSession;
  return writing.prepare({ engine, session: board } as unknown as Desk);
}

async function choose(...selection: Id[]): Promise<void> {
  engineState.value = { ...engine.state, selection, selectedBy: 'pointer' };
  await nextTick();
}

it('BRD-03 AK1: with a board nobody has used should lay a note ready and say so', async () => {
  objects.clear();
  session.isUntouched = true;

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ isDraft: true, isInvitation: true, isWaiting: false }),
  );
  expect(begin.mock.lastCall?.[0].object.props).toMatchObject({ x: 10, y: 20 });
  expect(invited).toHaveBeenCalledTimes(1);
});

it('BRD-03 AK2: with a board that has been emptied should not invite again', async () => {
  objects.clear();

  await prepare();

  expect(begin).not.toHaveBeenCalled();
});

it('BRD-03 AK1: with something else in use already should lay the note there without taking the focus', async () => {
  objects.clear();
  session.isUntouched = true;
  vi.stubGlobal('document', {
    activeElement: { closest: () => null },
    body: {},
    querySelector: () => null,
  });

  await prepare();

  expect(begin).not.toHaveBeenCalled();
  expect(engine.setDraft).toHaveBeenCalledTimes(1);
  expect(invited).not.toHaveBeenCalled();
});

it('BRD-03 AK1: with a menu opened while the board was loading should leave it open', async () => {
  objects.clear();
  session.isUntouched = true;
  vi.stubGlobal('document', { activeElement: null, body: {}, querySelector: () => ({}) });

  await prepare();

  expect(begin).not.toHaveBeenCalled();
  expect(engine.setDraft).toHaveBeenCalledTimes(1);
});

it('BRD-03 AK1: with keys pressed while the board was loading should pass them on once the note is open', async () => {
  objects.clear();
  session.isUntouched = true;
  earlyKeys.replay.mockImplementation(() => {
    expect(startOptions).toHaveLength(1);
    return Promise.resolve();
  });

  await prepare();

  expect(earlyKeys.replay).toHaveBeenCalledTimes(1);
});

it('BRD-03 AK1: with a text typed while the board was loading and something else in use by now should still put it on the board', async () => {
  objects.clear();
  session.isUntouched = true;
  earlyKeys = { ...earlyKeys, text: 'Ladder' };
  vi.stubGlobal('document', {
    activeElement: { closest: () => null },
    body: {},
    querySelector: () => null,
  });

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ isDraft: true, keepsFocus: true }),
  );
  expect(adopt).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: 'Ladder' }));
  expect(end).toHaveBeenCalledTimes(1);
  expect(earlyKeys.replay).not.toHaveBeenCalled();
  expect(earlyKeys.close).toHaveBeenCalled();
});

it('ZFL-12 AK1: with something in use on a board with objects should forget the keys', async () => {
  vi.stubGlobal('document', {
    activeElement: { closest: () => null },
    body: {},
    querySelector: () => null,
  });
  earlyKeys = { ...earlyKeys, text: 'n' };

  await prepare();

  expect(earlyKeys.close).toHaveBeenCalledTimes(1);
  expect(earlyKeys.replay).not.toHaveBeenCalled();
  expect(begin).not.toHaveBeenCalled();
});

it('BRD-03 AK2: with the first object of someone else should take the note away', async () => {
  objects.clear();
  session.isUntouched = true;
  await prepare();
  objects.set(note.id, note);

  writing.changed(new Set([note.id]));

  expect(end).toHaveBeenCalledTimes(1);
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it.each([
  ['their first object, a text', true],
  ['the first object of someone else', false],
])(
  'BRD-03 AK2, OBJ-02: with a text begun beside the note and %s should go on writing',
  async (...given) => {
    const [, isOwn] = given;
    const text = boardObject('text', {}, { id: newId() });
    objects.clear();
    session.isUntouched = true;
    await prepare();
    writing.write({ type: 'write', object: text, field: 'text', draft: true, caret: 'end' });
    end.mockClear();
    engine.setDraft.mockClear();
    const first = isOwn ? text : note;
    objects.set(first.id, first);

    writing.changed(new Set([first.id]));

    expect(end).not.toHaveBeenCalled();
    expect(engine.setDraft).not.toHaveBeenCalled();
  },
);

it('BRD-03 AK2: with the note left and an object of someone else should take the note away', async () => {
  objects.clear();
  session.isUntouched = true;
  await prepare();
  writing.end();
  objects.set(note.id, note);

  writing.changed(new Set([note.id]));

  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it('with a note clicked should wait for the first character', async () => {
  await prepare();

  await choose(note.id);

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ object: note, isWaiting: true, isDraft: false }),
  );
});

it('WRK-07 AK8: with a vote that begins should leave the keys to it', async () => {
  await prepare();
  await choose(note.id);

  continuesChosen.value = false;
  await nextTick();

  expect(end).toHaveBeenCalledTimes(1);
});

it('BAR-03 AK1: with a note chosen by opening its menu should leave the focus to the menu', async () => {
  await prepare();
  continuesChosen.value = false;

  await choose(note.id);

  expect(begin).not.toHaveBeenCalled();
});

it('BAR-03 AK1: with the menu closed again should wait for the first character', async () => {
  await prepare();
  continuesChosen.value = false;
  await choose(note.id);

  continuesChosen.value = true;
  await nextTick();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ object: note, isWaiting: true }),
  );
});

it('with several objects chosen should stop waiting', async () => {
  await prepare();
  await choose(note.id);

  await choose(note.id, newId());

  expect(end).toHaveBeenCalledTimes(1);
});

it('with someone writing should not be disturbed by a new selection', async () => {
  await prepare();
  opened = { object: note.id, isWriting: true };

  await choose(note.id);

  expect(begin).not.toHaveBeenCalled();
});

it('OBJ-10: with a locked note should neither wait nor open', async () => {
  objects.set(note.id, { ...note, props: { ...note.props, locked: true } } as BoardObject);
  await prepare();
  await choose(note.id);

  const locked = objects.get(note.id) as BoardObject;
  writing.write({ type: 'write', object: locked, field: 'text', draft: false, caret: 'end' });

  expect(begin).not.toHaveBeenCalled();
});

it('with a wish to write before the field was loaded should follow it afterwards', async () => {
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  expect(begin).not.toHaveBeenCalled();

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ object: note }));
});

it('with that wish taken back should forget it and the draft', async () => {
  writing.write({ type: 'write', object: note, field: 'text', draft: true, caret: 'end' });

  expect(writing.takeBack()).toBe(true);
  expect(writing.takeBack()).toBe(false);
  await prepare();

  expect(begin).not.toHaveBeenCalled();
});

it('with another object chosen before the field was loaded should wait in that one', async () => {
  const other = boardObject('note', {}, { id: newId() });
  objects.set(other.id, other);
  await choose(note.id);
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  await choose(other.id);

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ object: other, isWaiting: true }),
  );
});

it('with the new object chosen only after the wish to write should still open it', async () => {
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  await choose(note.id);

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ object: note, isWaiting: false }),
  );
});

it('with a new text left before the field was loaded should take the draft away', async () => {
  writing.write({ type: 'write', object: note, field: 'text', draft: true, caret: 'end' });

  const chosen = choose(newId());
  await Promise.all([chosen, prepare()]);

  expect(begin).not.toHaveBeenCalled();
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it('with an object chosen while loading and the focus elsewhere should leave the focus there', async () => {
  await choose(note.id);
  vi.stubGlobal('document', {
    activeElement: { closest: () => null },
    body: {},
    querySelector: () => null,
  });

  await prepare();

  expect(begin).not.toHaveBeenCalled();
});

it('with a field that waits should take the caret back, with none should open it again', async () => {
  await prepare();
  await choose(note.id);

  writing.resume();
  expect(resume).toHaveBeenCalledTimes(1);
  opened = { object: null, isWriting: false };
  writing.resume();

  expect(begin).toHaveBeenCalledTimes(2);
});

it('UX 5.3: with a note clicked should be ready for the next character, while writing not', async () => {
  await prepare();
  expect(writing.isReady()).toBe(false);

  await choose(note.id);
  expect(writing.isReady()).toBe(true);

  opened = { object: note.id, isWriting: true };
  expect(writing.isReady()).toBe(false);
});

it('ZUG-10 AK4: with the right to edit gone should stop writing', async () => {
  await prepare();

  mayEdit.value = false;
  await nextTick();

  expect(interrupt).toHaveBeenCalledTimes(1);
});

it('with the desk reporting what is written in should pass it on', async () => {
  await prepare();
  const [options] = vi.mocked(WritingDesk).mock.lastCall as [WritingDeskOptions];

  options.changed(note.id);

  expect(writing.object.value).toBe(note.id);
});

it('BRD-03 AK1: with something typed before the field was there should hand it over', async () => {
  objects.clear();
  session.isUntouched = true;
  typed.value = hello;

  await prepare();

  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
  expect(begin.mock.invocationCallOrder[0]).toBeLessThan(adopt.mock.invocationCallOrder[0] ?? 0);
  expect(adopt.mock.invocationCallOrder[0]).toBeLessThan(closed.mock.invocationCallOrder[0] ?? 0);
});

it('OBJ-01 AK4: with an input method composing should hand over only afterwards', async () => {
  objects.clear();
  session.isUntouched = true;
  typed.value = null;
  await prepare();
  expect(begin).not.toHaveBeenCalled();

  typed.value = hello;
  startOptions[0]?.composed();

  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
});

it('BRD-03 AK2: with somebody already typing should keep the note when others add an object', async () => {
  objects.clear();
  session.isUntouched = true;
  typed.value = hello;
  const prepared = prepare();
  objects.set(note.id, note);

  writing.changed(new Set([note.id]));
  await prepared;

  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
});

it('BRD-03 AK2: with somebody writing elsewhere before the field was there should let them go on', async () => {
  const other = boardObject('text', {}, { id: newId() });
  objects.clear();
  session.isUntouched = true;
  const prepared = prepare();
  writing.write({ type: 'write', object: other, field: 'text', draft: true, caret: 'end' });
  objects.set(note.id, note);
  engine.setDraft.mockClear();

  writing.changed(new Set([note.id]));
  typed.value = hello;
  await prepared;

  expect(engine.setDraft).not.toHaveBeenCalled();
  expect(begin.mock.lastCall?.[0].object.id).toBe(other.id);
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
});

it('with the first text left before the field was there should still save it', async () => {
  objects.clear();
  session.isUntouched = true;
  typed.value = hello;
  const prepared = prepare();

  startOptions[0]?.left();
  await prepared;

  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
  expect(end).toHaveBeenCalled();
  expect(writing.object.value).toBeNull();
});

it('OBJ-01: with a text of the board left before the field was there should choose its object', async () => {
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  typed.value = hello;

  startOptions[0]?.left();
  await prepared;

  expect(begin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ keepsFocus: true }));
  expect(engine.select).toHaveBeenCalledExactlyOnceWith([note.id]);
  expect(engine.focus).toHaveBeenCalled();
});

it('with something else chosen meanwhile should keep that choice', async () => {
  const other = newId();
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  typed.value = hello;
  startOptions[0]?.left();

  await choose(other);
  await prepared;

  expect(engine.select).toHaveBeenCalledExactlyOnceWith([other]);
});

it('BRD-03: with keys pressed after the text should pass them on once it is on the board', async () => {
  const dispatchEvent = vi.fn<(event: KeyboardEvent) => void>();
  vi.stubGlobal(
    'KeyboardEvent',
    class {
      readonly key: string;
      constructor(_type: string, { key }: { key: string }) {
        this.key = key;
      }
    },
  );
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    run();
  });
  const canvas = { closest: () => ({}), dispatchEvent };
  vi.stubGlobal('document', { activeElement: canvas, body: {}, querySelector: () => null });
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  typed.value = hello;
  startOptions[0]?.left();
  pressed = [{ key: 'Delete' } as KeyboardEvent];

  await prepared;

  expect(dispatchEvent.mock.lastCall?.[0].key).toBe('Delete');
  expect(end.mock.invocationCallOrder[0]).toBeLessThan(
    dispatchEvent.mock.invocationCallOrder[0] ?? 0,
  );
});

it('BAR-02 AK4: with a text written elsewhere on the page should hand it over to that place', async () => {
  const host = { element: {} as HTMLElement, next: vi.fn(), left: vi.fn() };
  const prepared = prepare();
  typed.value = hello;

  writing.writeAt(note, 'text', host);
  await prepared;

  expect(startOptions[0]?.parent).toBe(host.element);
  expect(begin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ host }));
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
});

it('WRK-04 AK8: with an empty note written in before the field was there should go on hidden beside it', async () => {
  isHidingNotes = true;
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  typed.value = hello;

  await prepared;

  expect(begin).not.toHaveBeenCalled();
  expect(beginBeside).toHaveBeenCalledExactlyOnceWith(note);
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
  expect(divertedFromEmpty).toHaveBeenCalledTimes(1);
});

it('WRK-04 AK8: with an empty note opened during a round should go on hidden beside it', async () => {
  isHidingNotes = true;
  await prepare();

  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });

  expect(begin).not.toHaveBeenCalled();
  expect(beginBeside).toHaveBeenCalledExactlyOnceWith(note);
  expect(divertedFromEmpty).toHaveBeenCalledTimes(1);
});

it('WRK-04 AK8: with an empty note opened in the list during a round should ask it for another one', async () => {
  isHidingNotes = true;
  await prepare();
  const host = { element: {} as HTMLElement, next: vi.fn(), left: vi.fn() };

  writing.writeAt(note, 'text', host);

  expect(host.next).toHaveBeenCalledTimes(1);
  expect(begin).not.toHaveBeenCalled();
  expect(beginBeside).not.toHaveBeenCalled();
});

it('WRK-04 AK8: with an empty note only clicked during a round should wait for nothing', async () => {
  isHidingNotes = true;
  await prepare();

  await choose(note.id);

  expect(begin).not.toHaveBeenCalled();
  expect(divertedFromEmpty).not.toHaveBeenCalled();
});

it('WRK-04 AK8: with a written note during a round should open it as usual', async () => {
  isHidingNotes = true;
  await prepare();
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Salad' }] }],
  };
  const written = {
    ...note,
    texts: { text: { ...emptyTextField(note.id), content } },
  } as BoardObject;

  writing.write({ type: 'write', object: written, field: 'text', draft: false, caret: 'end' });

  expect(begin).toHaveBeenCalledTimes(1);
  expect(beginBeside).not.toHaveBeenCalled();
});

it('with somebody drawing while the field arrives should hand over only afterwards', async () => {
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  typed.value = hello;
  engineState.value = { ...engine.state, gesture: 'draw' } as unknown as EngineState;

  await prepared;
  expect(adopt).not.toHaveBeenCalled();
  engineState.value = { ...engine.state, gesture: 'none' };
  await nextTick();

  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
});

it('OBJ-14 AK3: with the full field still on its way should take the caret back into the first one', async () => {
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  focused.mockClear();

  writing.refocus();

  expect(writing.object.value).toBe(note.id);
  expect(focused).toHaveBeenCalledTimes(1);
  await prepared;
});

it('ZUS-05: with the page left before the full field is there should keep the first characters', async () => {
  objects.clear();
  session.isUntouched = true;
  typed.value = hello;
  const prepared = prepare();

  writing.save();

  expect(writeBegun).toHaveBeenCalledExactlyOnceWith([
    expect.objectContaining({
      field: 'text',
      text: 'Hello',
      draft: { kind: 'note', props: expect.objectContaining({ ...look, x: 10, y: 20 }) },
    }),
  ]);
  await prepared;
});

it('ZUS-05: with first characters left by a reload should put them on the board', async () => {
  objects.clear();
  session.isUntouched = true;
  begun = [{ object: note.id, field: 'text', text: 'Hello', draft: draftOf(note) }];

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ object: expect.objectContaining({ id: note.id }), isDraft: true }),
  );
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
  expect(end).toHaveBeenCalled();
  expect(invited).not.toHaveBeenCalled();
  expect(writeBegun).toHaveBeenLastCalledWith([]);
});

it('ZUS-05: with the object gone after a reload should keep the first characters aside', async () => {
  begun = [{ object: newId(), field: 'text', text: 'Hello', draft: null }];

  await prepare();

  expect(begin).not.toHaveBeenCalled();
  expect(keepText).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ object: begun[0]?.object, field: 'text' }),
    'deleted',
  );
});

const captionId = newId();
const captionField = `caption/${captionId}`;
const captionPlace = { [`captions/${captionId}`]: { at: 0.25, offset: 0 } };

it.each([
  ['nothing on it', false, null, 'text'],
  ['a chosen text', true, captionField, captionField],
])(
  'OBJ-04 AK20: with a connector clicked that has %s should wait for characters there',
  async (_, hasText, chosenCaption, field) => {
    const plain = boardObject('connector', hasText ? captionPlace : {}, { id: newId() });
    const connector = hasText ? withTexts(plain, { [captionField]: 'Yes' }) : plain;
    objects.set(connector.id, connector);
    await prepare();

    engineState.value = {
      ...engine.state,
      selection: [connector.id],
      selectedBy: 'pointer',
      chosenCaption,
    };
    await nextTick();

    expect(begin).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ object: connector, field, isWaiting: true }),
    );
  },
);

it('OBJ-04 AK20: with a click on the line beside its texts should leave open which one is meant', async () => {
  const connector = withTexts(boardObject('connector', captionPlace, { id: newId() }), {
    [captionField]: 'Yes',
  });
  objects.set(connector.id, connector);
  await prepare();

  await choose(connector.id);

  expect(begin).not.toHaveBeenCalled();
});

it('OBJ-04 AK18, ZUS-05: with a new text begun before a reload should go on with it at its place', async () => {
  const connector = boardObject('connector', {}, { id: newId() });
  objects.set(connector.id, connector);
  const drawn = { ...connector, props: { ...connector.props, ...captionPlace } } as BoardObject;
  begun = [{ object: connector.id, field: captionField, text: 'Ye', draft: draftOf(drawn) }];

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ field: captionField, isDraft: true }),
  );
  expect(begin.mock.lastCall?.[0].object.props).toMatchObject(captionPlace);
  expect(adopt).toHaveBeenCalledWith(expect.objectContaining({ text: 'Ye' }));
});

it('OBJ-04 AK18, ZUS-05: with the text removed by someone else before a reload should keep the words', async () => {
  const connector = boardObject('connector', {}, { id: newId() });
  objects.set(connector.id, connector);
  begun = [{ object: connector.id, field: captionField, text: 'Ye', draft: null }];

  await prepare();

  expect(begin).not.toHaveBeenCalled();
  expect(keepText).toHaveBeenCalledWith(
    expect.objectContaining({ object: connector.id, field: captionField }),
    'deleted',
  );
});
