import { kinds, orderBetween, creationLike } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { highestOrder } from '../connection/adoption';
import { mira, newId, noteProps, openTab, pass } from '../connection/test-support';
import { boardObject } from '../board/test-support';
import {
  server,
  rounds,
  startServers,
  openMira,
  openJonas,
  begin,
  reveal,
  richText,
  createNote,
  write,
  textOf,
  comeLate,
  refuseTexts,
  shownSelection,
} from './test-support/hidden-session';

beforeEach(startServers);

it('WRK-04 AK8: with a place outside the area should tell where the note has gone', async () => {
  const { session, events } = await openMira();
  begin();
  rounds.answer = () => ({ place: { x: 200, y: 100 } });

  const note = createNote(session, 9_000);
  await pass();

  expect(events.placed).toHaveBeenCalledExactlyOnceWith(new Set([note]));
  expect(session.view.get(note)?.props).toMatchObject({ x: 200, y: 100 });
});

it('with undo should take back a hidden note, and with redo bring it back', async () => {
  const { session } = await openMira();
  begin();
  const note = createNote(session);
  write(session, note, 'again');
  await pass();

  session.undo();
  const afterUndo = session.view.get(note);
  session.redo();

  expect(afterUndo).toBeUndefined();
  expect(textOf(session, note)).toBe('again');
});

it('WRK-04 AK8: with another object made during a round should put it on the board and say so', async () => {
  const { session, events } = await openMira();
  begin();
  const object = newId();

  session.perform({
    operations: [creationLike(boardObject('text', { width: 100, sizing: 'auto' }), object)],
  });
  await pass();

  expect(rounds.received).toEqual([]);
  expect(events.addedOpenly).toHaveBeenCalledTimes(1);
});

it('WRK-05 AK3: with an open object after hidden notes should tell nobody how many there are', async () => {
  const { session } = await openMira();
  begin({ names: 'anonymous', others: 'count' });
  for (const x of [0, 300, 600]) createNote(session, x);
  const object = newId();
  const order = orderBetween(highestOrder(session.view), null);

  session.perform({
    operations: [
      {
        op: 'create',
        object,
        kind: 'shape',
        props: { ...kinds.shape.defaults(), x: 0, y: 600, order },
      },
    ],
  });
  await pass();

  const [entry] = server.board.entries;
  expect(rounds.saved.size).toBe(3);
  expect(entry?.operations).toMatchObject([
    { op: 'create', object: { id: object, props: { order: orderBetween(null, null) } } },
  ]);
});

it('WRK-04 AK8: with a note written during a round should not say that others see it', async () => {
  const { session, events } = await openMira();
  begin();

  const note = createNote(session);
  await pass();

  expect(session.isHidden(note)).toBe(true);
  expect(events.addedOpenly).not.toHaveBeenCalled();
});

it('WRK-06 AK3: with the reveal should show the notes of all at the same moment', async () => {
  const first = await openMira();
  const second = await openJonas();
  begin();
  const note = createNote(first.session);
  write(first.session, note, 'mine');
  await pass();

  reveal();
  await pass(980);
  const before = second.session.view.get(note);
  await pass(40);

  expect(before).toBeUndefined();
  expect(textOf(second.session, note)).toBe('mine');
  expect(textOf(first.session, note)).toBe('mine');
  expect(first.session.view.get(note)?.createdSeq).toBeGreaterThan(0);
});

it('WRK-06 AK3: with the reveal on its way should keep the own note in view', async () => {
  const { session } = await openMira();
  begin();
  const note = createNote(session);
  write(session, note, 'mine');
  await pass();

  reveal();
  await pass(500);

  expect(textOf(session, note)).toBe('mine');
});

it('WRK-06 AK2: with a new note after the reveal should ask the person', async () => {
  const tab = await openMira();
  begin();

  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'too late');
  });

  expect(tab.session.state.lateNotes).toMatchObject([
    { wasSaved: false, names: 'shown', draft: { content: richText('too late') } },
  ]);
  expect(tab.hiddenNotes.notes.size).toBe(1);
});

it('with the question answered should forget the late note', async () => {
  const tab = await openMira();
  begin();
  let note = '';
  await comeLate(tab, () => {
    note = createNote(tab.session);
    write(tab.session, note, 'too late');
  });

  tab.session.forgetLate(note);
  await pass();

  expect(tab.session.state.lateNotes).toEqual([]);
  expect(tab.hiddenNotes.notes.size).toBe(0);
});

it('WRK-05 AK3: with the server refusing the late note for good should keep its text and put nothing on the board', async () => {
  const tab = await openMira();
  begin({ names: 'anonymous' });
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'a day late');
  });
  const [late] = tab.session.state.lateNotes;
  const sent = server.board.entries.length;

  if (late !== undefined) tab.session.keepLate(late);
  await pass();

  expect(tab.session.state).toMatchObject({
    lateNotes: [],
    keptTexts: [{ cause: 'too_late', content: richText('a day late') }],
  });
  expect([...tab.queue.texts.values()]).toMatchObject([{ cause: 'too_late' }]);
  expect(tab.hiddenNotes.notes.size).toBe(0);
  expect(server.board.entries).toHaveLength(sent);
});

it('WRK-05 AK3: with the text of a refused late note impossible to store should leave the note in the browser', async () => {
  const tab = await openMira();
  begin({ names: 'anonymous' });
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'a day late');
  });
  const [late] = tab.session.state.lateNotes;
  refuseTexts(tab);

  if (late !== undefined) tab.session.keepLate(late);
  await pass();

  expect(tab.events.storageFailed).toHaveBeenCalledOnce();
  expect(tab.session.state).toMatchObject({
    lateNotes: [],
    keptTexts: [{ content: richText('a day late') }],
  });
  expect([...tab.hiddenNotes.notes.values()]).toMatchObject([
    { draft: { content: richText('a day late') } },
  ]);
});

it('WRK-06 AK2: with a revealed note deleted meanwhile and its text impossible to store should leave the note in the browser', async () => {
  const tab = await openMira();
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();
  server.disconnect();
  write(tab.session, note, 'second');
  reveal();
  await pass(2_000);
  server.board.change(0, [{ op: 'delete', object: note }]);
  refuseTexts(tab);

  server.isReachable = true;
  tab.session.reconnect();
  await pass();

  expect(tab.session.state.keptTexts).toMatchObject([
    { cause: 'deleted', content: richText('second') },
  ]);
  expect([...tab.hiddenNotes.notes.values()]).toMatchObject([
    { draft: { content: richText('second') } },
  ]);
});

it('WRK-06 AK2: with a late version to take the place of the revealed one impossible to store should leave the note in the browser', async () => {
  const tab = await openMira();
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();

  await comeLate(tab, () => {
    write(tab.session, note, 'second');
    vi.spyOn(tab.queue, 'save').mockRejectedValue(new Error('The disk is full'));
  });
  await vi.dynamicImportSettled();
  await pass();

  expect(textOf(tab.session, note)).toBe('second');
  expect([...tab.hiddenNotes.notes.values()]).toMatchObject([
    { draft: { content: richText('second') } },
  ]);
});

it('WRK-06 AK2: with a late note added although the answer was lost should know that it is on the board', async () => {
  const [tab, other] = [await openMira(), await openJonas()];
  begin({ names: 'withheld' });
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'too late');
  });
  const [late] = tab.session.state.lateNotes;
  if (late === undefined || late.addedAs === null) throw new Error('Nobody has been asked');
  const before = tab.session.isAdded(late);
  await pass(2_000);
  other.session.reconnect();
  await pass(2_000);

  other.session.perform({
    operations: [{ op: 'create', object: late.addedAs, kind: 'note', props: noteProps() }],
  });
  await pass();

  expect([before, tab.session.isAdded(late)]).toEqual([false, true]);
});

it('with an empty note after the reveal should drop it without asking', async () => {
  const tab = await openMira();
  begin();

  await comeLate(tab, () => {
    createNote(tab.session);
  });

  expect(tab.session.state.lateNotes).toEqual([]);
  expect(tab.hiddenNotes.notes.size).toBe(0);
});

it('with a later version of a revealed note should replace its text', async () => {
  const tab = await openMira();
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();

  await comeLate(tab, () => {
    write(tab.session, note, 'second');
  });
  await pass();

  const content = server.board.state.objects.get(note)?.texts['text']?.content;
  expect(content).toEqual(richText('second'));
  expect(tab.session.state.lateNotes).toEqual([]);
});

it('WRK-05 AK3: with a later version of an anonymous note should ask instead of replacing it', async () => {
  const tab = await openMira();
  begin({ names: 'anonymous', others: 'count' });
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();

  await comeLate(tab, () => {
    write(tab.session, note, 'second');
  });

  expect(tab.session.state.lateNotes).toMatchObject([{ wasSaved: true, names: 'anonymous' }]);
});

it('WRK-05 AK3: with the own hidden note selected should tell nobody about it', async () => {
  const first = await openMira();
  const second = await openJonas();
  begin({ names: 'withheld' });
  const note = createNote(first.session);

  first.session.showPresence({ selection: [note], writing: note });
  await pass();

  expect(shownSelection(second)).toEqual([]);
});

it.each(['withheld', 'anonymous'] as const)(
  'WRK-05 AK3: with the reveal of a round with names %s should not tell which note was selected',
  async (names) => {
    const first = await openMira();
    const second = await openJonas();
    begin({ names });
    const note = createNote(first.session);
    write(first.session, note, 'mine');
    first.session.showPresence({ selection: [note] });
    await pass();
    reveal();
    await pass(2_000);

    first.session.showPresence({ pointer: { x: 1, y: 1 } });
    await pass();

    expect(shownSelection(second)).toEqual([]);
    expect(first.events.unnamed).toHaveBeenCalledWith(new Set([note]));
    expect(first.session.undo()).toBeNull();
  },
);

it('WRK-05 AK3: with the reveal of a round without names should take the notes out of the stored steps at once', async () => {
  const openSocket = rounds.behind(server.socketFor(mira, 0));
  const stored: string[] = [];
  const historyStore = {
    ...{ read: () => undefined, write: vi.fn(), close: vi.fn() },
    // At once, like the storage of a tab. Later the steps would no longer name the note in any case.
    writeNow: (serialize: (most: number) => string) => {
      stored.push(serialize(Infinity));
    },
  };
  const { session } = await openTab(server, { ports: { openSocket, historyStore } });
  await pass();
  await vi.dynamicImportSettled();
  begin({ names: 'anonymous' });
  const note = createNote(session);
  write(session, note, 'mine');
  await pass();

  reveal();
  await pass(2_000);

  expect(stored).toHaveLength(1);
  expect(stored[0]).not.toContain(note);
});
