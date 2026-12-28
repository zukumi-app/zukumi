import { changedObject } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import { WritingDesk } from './writing-desk';
import {
  typed,
  now,
  startOptions,
  closed,
  focused,
  engine,
  objects,
  session,
  mayEdit,
  continuesChosen,
  writing,
  note,
  begin,
  end,
  resume,
  interrupt,
  adopt,
  invited,
  earlyKeys,
  pressEarly,
  prepareWriting,
  endWriting,
  prepare,
  choose,
  hello,
} from './test-support/writing-page';

vi.mock(import('./text-field'), () => ({ openTextField: vi.fn() }));

vi.mock(import('./start-field'), () => ({
  openStartField: (options) => {
    startOptions.push(options);
    return {
      hasFocus: true,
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

beforeEach(prepareWriting);

afterEach(endWriting);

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
  pressEarly('Ladder');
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
  pressEarly('n');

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
  now.opened = { object: note.id, isWriting: true };

  await choose(note.id);

  expect(begin).not.toHaveBeenCalled();
});

it('OBJ-10: with a locked note should neither wait nor open', async () => {
  const locked = changedObject(note, { locked: true });
  objects.set(note.id, locked);
  await prepare();
  await choose(note.id);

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
  now.opened = { object: null, isWriting: false };
  writing.resume();

  expect(begin).toHaveBeenCalledTimes(2);
});

it('UX 5.3: with a note clicked should be ready for the next character, while writing not', async () => {
  await prepare();
  expect(writing.isReady()).toBe(false);

  await choose(note.id);
  expect(writing.isReady()).toBe(true);

  now.opened = { object: note.id, isWriting: true };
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
  const options = vi.mocked(WritingDesk).mock.lastCall?.[0];

  options?.changed(note.id);

  expect(writing.object.value).toBe(note.id);
});
