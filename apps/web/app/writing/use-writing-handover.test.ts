import { exampleText } from '@zukumi/model/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import { plainContent } from './start-text';
import {
  typed,
  now,
  startOptions,
  closed,
  focused,
  engine,
  objects,
  session,
  engineState,
  writing,
  note,
  begin,
  end,
  adopt,
  keepText,
  hello,
  beginBeside,
  divertedFromEmpty,
  prepareWriting,
  endWriting,
  prepare,
  choose,
} from './test-support/writing-page';

vi.mock(import('./text-field'), () => ({ openTextField: vi.fn() }));

vi.mock(import('./start-field'), () => ({
  openStartField: (options) => {
    startOptions.push(options);
    return {
      get hasFocus() {
        return now.hasFocus;
      },
      soFar: typed.value ?? hello,
      focus: focused,
      rest: vi.fn<() => void>(),
      take: () => typed.value,
      close: closed,
    };
  },
  listenForObject: () => ({ close: () => now.pressed }),
}));

vi.mock(import('./writing-desk'), { spy: true });

const [row, column] = [newId(), newId()];
const cell = `cell/${row}/${column}`;
const table = boardObject(
  'table',
  {
    header: true,
    ...{ [`rows/${row}`]: { rank: 'V00000', height: 44 } },
    ...{ [`columns/${column}`]: { rank: 'V00000', width: 160 } },
  },
  { id: newId() },
);

beforeEach(prepareWriting);

afterEach(endWriting);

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

it.each([
  ['its row', () => objects.set(table.id, boardObject('table', {}, { id: table.id }))],
  ['the whole table', () => objects.delete(table.id)],
])(
  'ZUS-05: with %s deleted before the field was there should keep the text of a cell aside',
  async (_, remove) => {
    objects.set(table.id, table);
    const prepared = prepare();
    writing.write({ type: 'write', object: table, field: cell, draft: false, caret: 'end' });
    typed.value = { ...hello, held: [{ type: 'text', text: ' again' }] };
    remove();

    await prepared;

    expect(keepText).toHaveBeenCalledExactlyOnceWith(
      { object: table.id, field: cell, content: plainContent('Hello again') },
      'deleted',
    );
    expect(begin).not.toHaveBeenCalled();
  },
);

it('ZUS-05: with nothing typed in a cell that is gone should keep nothing aside', async () => {
  objects.set(table.id, table);
  const prepared = prepare();
  writing.write({ type: 'write', object: table, field: cell, draft: false, caret: 'end' });
  objects.delete(table.id);

  await prepared;

  expect(keepText).not.toHaveBeenCalled();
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
  now.pressed = [new KeyboardEvent('keydown', { key: 'Delete' })];

  await prepared;

  expect(dispatchEvent.mock.lastCall?.[0].key).toBe('Delete');
  expect(end.mock.invocationCallOrder[0]).toBeLessThan(
    dispatchEvent.mock.invocationCallOrder[0] ?? 0,
  );
});

const hostAt = (element: HTMLElement) => ({
  element,
  next: vi.fn<() => void>(),
  left: vi.fn<() => void>(),
  linkAsked: vi.fn<(current: string | null) => void>(),
});

it('BAR-02 AK4: with a text written elsewhere on the page should hand it over to that place', async () => {
  const element = document.createElement('div');
  const host = hostAt(element);
  const prepared = prepare();
  typed.value = hello;

  writing.writeAt(note, 'text', host);
  await prepared;

  expect(startOptions[0]?.parent).toBe(host.element);
  const place: unknown = expect.objectContaining(host);
  expect(begin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ host: place }));
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
});

it('WRK-04 AK8: with an empty note written in before the field was there should go on hidden beside it', async () => {
  now.isHidingNotes = true;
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
  now.isHidingNotes = true;
  await prepare();

  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });

  expect(begin).not.toHaveBeenCalled();
  expect(beginBeside).toHaveBeenCalledExactlyOnceWith(note);
  expect(divertedFromEmpty).toHaveBeenCalledTimes(1);
});

it('WRK-04 AK8: with an empty note opened in the list during a round should ask it for another one', async () => {
  now.isHidingNotes = true;
  await prepare();
  const element = document.createElement('div');
  const host = hostAt(element);

  writing.writeAt(note, 'text', host);

  expect(host.next).toHaveBeenCalledTimes(1);
  expect(begin).not.toHaveBeenCalled();
  expect(beginBeside).not.toHaveBeenCalled();
});

it('WRK-04 AK8: with an empty note only clicked during a round should wait for nothing', async () => {
  now.isHidingNotes = true;
  await prepare();

  await choose(note.id);

  expect(begin).not.toHaveBeenCalled();
  expect(divertedFromEmpty).not.toHaveBeenCalled();
});

it('WRK-04 AK8: with a written note during a round should open it as usual', async () => {
  now.isHidingNotes = true;
  await prepare();
  const written = { ...note, texts: { text: exampleText(note.id, 'Salad') } };

  writing.write({ type: 'write', object: written, field: 'text', draft: false, caret: 'end' });

  expect(begin).toHaveBeenCalledTimes(1);
  expect(beginBeside).not.toHaveBeenCalled();
});

it('with somebody drawing while the field arrives should hand over only afterwards', async () => {
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  typed.value = hello;
  engineState.value = { ...engine.state, gesture: 'draw' };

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

it('OBJ-01 AK4: with a text left in the middle of a character should hand over only once it is complete', async () => {
  const prepared = prepare();
  writing.write({ type: 'write', object: note, field: 'text', draft: false, caret: 'end' });
  typed.value = null;
  startOptions[0]?.left();
  await prepared;
  const early = adopt.mock.calls.length;

  typed.value = hello;
  startOptions[0]?.composed();

  expect(early).toBe(0);
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
  expect(begin.mock.lastCall?.[0].object.id).toBe(note.id);
});

const elsewhere = { closest: () => null };
const pageWith = (activeElement: object | null) => ({
  ...{ activeElement, body: {}, querySelector: () => null },
});

it('BRD-03 AK1: with the focus lost while the field was loading should write in the note all the same', async () => {
  objects.clear();
  session.isUntouched = true;
  const prepared = prepare();
  const page = pageWith(null);
  vi.stubGlobal('document', { ...page, activeElement: page.body });
  now.hasFocus = false;
  const before = [startOptions.length, focused.mock.calls.length, begin.mock.calls.length];

  await prepared;

  expect(before).toEqual([1, 1, 0]);
  expect(begin).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ isInvitation: true, isWaiting: false, keepsFocus: false }),
  );
  expect(begin.mock.invocationCallOrder[0]).toBeLessThan(closed.mock.invocationCallOrder[0] ?? 0);
});

it('BRD-03 AK1: with something else chosen while the field was loading should leave the focus there', async () => {
  objects.clear();
  session.isUntouched = true;
  const prepared = prepare();
  now.hasFocus = false;
  vi.stubGlobal('document', pageWith(elsewhere));

  await prepared;

  expect(begin).not.toHaveBeenCalled();
});

it('BRD-03 AK1: with another tool chosen while the field was loading should not take the focus', async () => {
  objects.clear();
  session.isUntouched = true;
  const prepared = prepare();
  now.hasFocus = false;
  engineState.value = { ...engine.state, tool: 'note' };

  await prepared;

  expect(begin).not.toHaveBeenCalled();
});

it('BRD-03 AK1: with the board there before its first picture should invite to write', async () => {
  objects.clear();
  session.isUntouched = true;
  engineState.value = null;

  await prepare();

  expect(begin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ isInvitation: true }));
});

it('BRD-03 AK1: with the focus lost should take it back into the open field', async () => {
  objects.clear();
  session.isUntouched = true;
  const prepared = prepare();
  focused.mockImplementationOnce(() => {
    vi.stubGlobal('document', pageWith(elsewhere));
  });

  const hasIt = writing.regainFocus();

  expect(hasIt).toBe(true);
  await prepared;
});

it('BRD-03 AK1: with something else in use should not take the focus from it', async () => {
  objects.clear();
  session.isUntouched = true;
  const prepared = prepare();
  focused.mockClear();
  vi.stubGlobal('document', pageWith(elsewhere));

  const hasIt = writing.regainFocus();

  expect(hasIt).toBe(false);
  expect(focused).not.toHaveBeenCalled();
  await prepared;
});

it('with no field open should leave the focus alone', () => {
  expect(writing.regainFocus()).toBe(false);
});
