import {
  emptyTextField,
  kinds,
  orderBetween,
  plainText,
  type Id,
  type Operation,
  type Point,
  type RichText,
  type RoundInfo,
  type WritableProps,
} from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import { highestOrder } from '../connection/adoption';
import type { BoardSession } from '../connection/board-session';
import {
  jonas,
  mira,
  newId,
  noteProps,
  openTab,
  pass,
  TestServer,
  type TestTab,
} from '../connection/test-support';
import { lockedByRound, openRound, RoundServer } from './test-support';

let server: TestServer;
let rounds: RoundServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  rounds = new RoundServer();
  return () => {
    vi.useRealTimers();
  };
});

type TabChoice = Pick<TestTab, 'queue' | 'hiddenNotes'>;

async function openMira(kept: Partial<TabChoice> = {}): Promise<TestTab> {
  const openSocket = rounds.behind(server.socketFor(mira, 0));
  const tab = await openTab(server, { ...kept, ports: { openSocket } });
  await pass();
  await vi.dynamicImportSettled();
  return tab;
}

async function openJonas(): Promise<TestTab> {
  const openSocket = rounds.behind(server.socketFor(jonas, 1));
  const tab = await openTab(server, { person: jonas, ports: { openSocket } });
  await pass();
  return tab;
}

function begin(change: Partial<RoundInfo> = {}): void {
  server.rules = [lockedByRound];
  rounds.change(openRound(change));
}

/** The server shows the saved notes to everybody after a second, all under new texts. */
function reveal(): void {
  server.rules = [];
  const shownAt = new Date(Date.now() + 1_000).toISOString();
  const operations = [...rounds.saved.values()].map(({ id, place, look, content }) => ({
    op: 'put' as const,
    object: {
      id,
      kind: 'note' as const,
      props: {
        ...{ parent: null, groups: [], locked: false, protected: false, rotation: 0 },
        ...{ order: 'V00000', author: null, fontSizeLimit: null },
        ...place,
        ...look,
      },
      texts: { text: fieldWith(content, id) },
    },
  }));
  server.board.change(0, operations, shownAt);
  rounds.change(rounds.round && { ...rounds.round, shownAt });
}

function richText(text: string): RichText {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

function fieldWith(content: RichText | null, note: Id) {
  const empty = emptyTextField(note);
  return content === null ? empty : { ...empty, content, tail: [textUpdateFrom(content, empty)] };
}

function createNote(session: BoardSession, x = 0): Id {
  const object = newId();
  session.perform({
    operations: [{ op: 'create', object, kind: 'note', props: noteProps({ x }) }],
  });
  return object;
}

function shapeProps(change: Partial<WritableProps<'shape'>> = {}): WritableProps<'shape'> {
  return { ...kinds.shape.defaults(), x: 0, y: 0, order: 'V00000', ...change };
}

function stackProps(): WritableProps<'stack'> {
  return { ...kinds.stack.defaults(), x: 400, y: 300, order: 'V00001' };
}

function stackWith(notes: readonly Id[], place: Point): Operation[] {
  const stack = newId();
  return [
    { op: 'create', object: stack, kind: 'stack', props: { ...stackProps(), ...place } },
    ...notes.map((object) => ({
      ...{ op: 'create' as const, object, kind: 'note' as const },
      props: noteProps({ parent: stack }),
    })),
  ];
}

function write(session: BoardSession, object: Id, text: string): void {
  const content = richText(text);
  const field = session.view.get(object)?.texts.text ?? emptyTextField(object);
  const operation: Operation = {
    op: 'text',
    object,
    field: 'text',
    generation: field.generation,
    update: textUpdateFrom(content, field),
  };
  session.perform({ operations: [operation], texts: [{ object, field: 'text', content }] });
}

function textOf(session: BoardSession, object: Id): string | null {
  const content = session.view.get(object)?.texts.text?.content;
  return content === undefined ? null : plainText(content);
}

it('WRK-04 AK2: with a note written during a round should send nothing of it to the board', async () => {
  const { session } = await openMira();
  begin();

  const note = createNote(session);
  write(session, note, 'secret');
  await pass();

  expect(server.board.entries).toEqual([]);
  expect(rounds.saved.get(note)?.content).toEqual(richText('secret'));
  expect(textOf(session, note)).toBe('secret');
});

it('WRK-04 AK2: with a hidden note waiting should keep it apart from the changes of the board', async () => {
  const { session, queue, hiddenNotes } = await openMira();
  begin();
  server.disconnect();

  const note = createNote(session);
  await pass();

  expect(queue.queued.size).toBe(0);
  expect([...hiddenNotes.notes.keys()]).toEqual([note]);
});

it('ZUS-05 AK4: with a hidden note on its way should not say "saved" until it is confirmed', async () => {
  const { session } = await openMira();
  begin();
  server.disconnect();

  createNote(session);
  await pass(4_000);

  expect(session.state).toMatchObject({ status: 'offline', waitingObjects: 1 });
});

it('with everything confirmed should have nothing left in the storage', async () => {
  const { session, hiddenNotes } = await openMira();
  begin();

  createNote(session);
  await pass();

  expect(hiddenNotes.notes.size).toBe(0);
  expect(session.state).toMatchObject({ status: 'saved', waitingObjects: 0 });
});

it('WRK-04 AK7: with the page loaded again should show the own notes with their text', async () => {
  const first = await openMira();
  begin();
  const note = createNote(first.session, 40);
  write(first.session, note, 'mine');
  await pass();
  first.session.stop();

  const { session } = await openMira();

  expect(textOf(session, note)).toBe('mine');
  expect(session.view.get(note)?.props.x).toBe(40);
});

it('WRK-04 AK7: with the notes arriving before the round should show them all the same', async () => {
  const first = await openMira();
  begin();
  const note = createNote(first.session);
  write(first.session, note, 'mine');
  await pass();
  first.session.stop();
  rounds.greetsNotesFirst = true;

  const { session } = await openMira();

  expect(textOf(session, note)).toBe('mine');
});

it('WRK-04 AK7: with the connection lost while writing should save the text afterwards', async () => {
  const { session } = await openMira();
  begin();
  const note = createNote(session);
  await pass();
  server.disconnect();
  write(session, note, 'offline');

  server.isReachable = true;
  session.reconnect();
  await pass();

  expect(rounds.saved.get(note)?.content).toEqual(richText('offline'));
});

it('WRK-04 AK7: with the page closed offline should send the text on the next visit', async () => {
  const first = await openMira();
  begin();
  server.disconnect();
  const note = createNote(first.session);
  write(first.session, note, 'later');
  await pass();
  first.session.stop();
  server.isReachable = true;

  await openMira(first);

  expect(rounds.saved.get(note)?.content).toEqual(richText('later'));
});

it('WRK-04 AK7: with the last words confirmed before the greeting should still show them after a reload', async () => {
  const first = await openMira();
  begin();
  const [note, other] = [createNote(first.session), newId()];
  await pass();
  server.disconnect();
  write(first.session, note, 'the last words');
  first.session.perform({
    operations: [{ op: 'create', object: other, kind: 'note', props: noteProps({ x: 500 }) }],
  });
  await pass();
  first.session.stop();
  server.isReachable = true;
  rounds.greetingTakes = 100;

  const { session } = await openMira(first);
  await pass(1_000);

  expect(textOf(session, note)).toBe('the last words');
  expect(session.view.get(other)?.kind).toBe('note');
});

it('WRK-04 AK8: with a note the round has overtaken should go on hidden and say so', async () => {
  const { session, events } = await openMira();
  server.rules = [lockedByRound];

  const note = createNote(session);
  write(session, note, 'just before');
  begin();
  await pass();

  expect(rounds.saved.get(note)?.content).toEqual(richText('just before'));
  expect(textOf(session, note)).toBe('just before');
  expect(events.hidden).toHaveBeenCalledWith(1);
  expect(events.rejected).not.toHaveBeenCalled();
  expect(session.state.keptTexts).toEqual([]);
});

it('WRK-04 AK8: with a shape added together with an overtaken note should still show it to everybody', async () => {
  const { session, events } = await openMira();
  server.rules = [lockedByRound];
  const [note, other] = [newId(), newId()];

  session.perform({
    operations: [
      { op: 'create', object: note, kind: 'note', props: noteProps() },
      {
        op: 'create',
        object: other,
        kind: 'shape',
        props: { ...kinds.shape.defaults(), x: 0, y: 0, order: 'V00000' },
      },
    ],
  });
  begin();
  await pass(1_000);

  expect(server.board.state.objects.has(other)).toBe(true);
  expect(server.board.state.objects.get(note)?.kind).not.toBe('note');
  expect(session.view.get(note)?.kind).toBe('note');
  expect(events.hidden).toHaveBeenCalledWith(1);
  expect(events.rejected).not.toHaveBeenCalled();
});

it('WRK-05 AK3: with a group the round has overtaken should not tell by a group of one that a note is hidden', async () => {
  const { session } = await openMira();
  server.rules = [lockedByRound];
  const [note, other] = [newId(), newId()];
  const groups = [newId()];

  session.perform({
    operations: [
      { op: 'create', object: note, kind: 'note', props: noteProps({ groups }) },
      { op: 'create', object: other, kind: 'shape', props: shapeProps({ groups }) },
    ],
  });
  begin();
  await pass(1_000);

  expect(rounds.saved.has(note)).toBe(true);
  expect(server.board.state.objects.get(other)?.props.groups).toEqual([]);
});

it('WRK-05 AK3: with a stack copied during a round should not show others an empty one', async () => {
  const { session } = await openMira();
  begin();
  const [stack, first, second, line, shape] = [newId(), newId(), newId(), newId(), newId()];
  const { start, end, ...connector } = kinds.connector.defaults();

  session.perform({
    operations: [
      { op: 'create', object: stack, kind: 'stack', props: stackProps() },
      {
        op: 'create',
        object: first,
        kind: 'note',
        props: noteProps({ x: 9_000, parent: stack, rank: 'V00000' }),
      },
      {
        op: 'create',
        object: second,
        kind: 'note',
        props: noteProps({ x: -9_000, parent: stack, rank: 'V00001' }),
      },
      { op: 'create', object: shape, kind: 'shape', props: shapeProps() },
      {
        op: 'create',
        object: line,
        kind: 'connector',
        props: {
          ...{ ...connector, x: 0, y: 0, order: 'V00002' },
          ...{ start: { ...start, object: shape }, end: { ...end, object: stack } },
        },
      },
    ],
  });
  await pass();

  expect([...server.board.state.objects.keys()]).toEqual([shape]);
  expect([first, second].map((note) => session.view.get(note)?.props)).toMatchObject([
    { x: 400, y: 300, parent: null, rank: null },
    { x: 420, y: 320, parent: null, rank: null },
  ]);
  expect([...rounds.saved.values()].map(({ place }) => place)).toEqual([
    { x: 400, y: 300 },
    { x: 420, y: 320 },
  ]);
});

/** Where the notes of a stack lie that is copied there. */
const edges = [
  ['left', { x: -10_000_000, y: 300 }, { x: -9_999_980, y: 320 }],
  ['top', { x: 400, y: -10_000_000 }, { x: 420, y: -9_999_980 }],
  ['right', { x: 9_999_990, y: 300 }, { x: 10_000_000, y: 320 }],
  ['bottom', { x: 400, y: 9_999_990 }, { x: 420, y: 10_000_000 }],
] as const;

it.each(edges)(
  'WRK-05 AK3: with a stack copied to the %s edge of the board during a round should keep all its notes on the board',
  async (_edge, place, next) => {
    const { session } = await openMira();
    begin();
    const notes = [newId(), newId()];

    session.perform({ operations: stackWith(notes, place) });
    await pass();

    expect(notes.map((note) => session.view.get(note)?.props)).toMatchObject([place, next]);
    expect([...rounds.saved.values()].map((note) => note.place)).toEqual([place, next]);
  },
);

it.each(edges)(
  'WRK-05 AK3: with a stack at the %s edge of the board the round has overtaken should keep all its notes on the board',
  async (_edge, place, next) => {
    const { session } = await openMira();
    server.rules = [lockedByRound];
    const notes = [newId(), newId()];

    session.perform({ operations: stackWith(notes, place) });
    begin();
    await pass(1_000);

    expect(notes.map((note) => session.view.get(note)?.props)).toMatchObject([place, next]);
    expect([...rounds.saved.values()].map((note) => note.place)).toEqual([place, next]);
  },
);

it('WRK-05 AK3: with a stack the round has overtaken should not show others an empty one', async () => {
  const { session } = await openMira();
  server.rules = [lockedByRound];
  const [stack, note] = [newId(), newId()];

  session.perform({
    operations: [
      { op: 'create', object: stack, kind: 'stack', props: stackProps() },
      { op: 'create', object: note, kind: 'note', props: noteProps({ x: 9_000, parent: stack }) },
    ],
  });
  begin();
  await pass(1_000);

  expect(server.board.state.objects.size).toBe(0);
  expect(session.view.get(note)?.props).toMatchObject({ x: 400, y: 300, parent: null });
});

it('with an empty stack copied during a round should show it to everybody like any other object', async () => {
  const { session } = await openMira();
  begin();
  const [stack, note] = [newId(), newId()];

  session.perform({
    operations: [
      { op: 'create', object: stack, kind: 'stack', props: stackProps() },
      { op: 'create', object: note, kind: 'note', props: noteProps({ x: 9_000 }) },
    ],
  });
  await pass();

  expect([...server.board.state.objects.keys()]).toEqual([stack]);
  expect(session.view.get(note)?.props).toMatchObject({ x: 9_000 });
});

it('with a copied stack taken back and repeated during a round should have the notes again and no stack', async () => {
  const { session, events } = await openMira();
  begin();
  const [stack, note] = [newId(), newId()];
  session.perform({
    operations: [
      { op: 'create', object: stack, kind: 'stack', props: stackProps() },
      { op: 'create', object: note, kind: 'note', props: noteProps({ parent: stack }) },
    ],
  });
  await pass();
  session.undo();
  const afterUndo = [...session.view.ids()];

  session.redo();
  await pass();

  expect(afterUndo).toEqual([]);
  expect([...session.view.ids()]).toEqual([note]);
  expect(server.board.entries).toEqual([]);
  expect(events.rejected).not.toHaveBeenCalled();
});

it('WRK-05 AK3: with a connector led to a hidden note should save the rest of the step, also after undo and redo', async () => {
  const { session, events } = await openMira();
  const line = newId();
  const props = { ...kinds.connector.defaults(), x: 0, y: 0, order: 'V00000' } as const;
  session.perform({ operations: [{ op: 'create', object: line, kind: 'connector', props }] });
  await pass();
  begin();
  const end = { object: createNote(session), anchor: null, x: 0, y: 0 };
  session.perform({ operations: [{ op: 'set', object: line, props: { end, route: 'straight' } }] });
  await pass();
  session.undo();
  await pass();

  session.redo();
  await pass();

  const saved = server.board.state.objects.get(line);
  expect(saved?.props).toMatchObject({ end: props.end, route: 'straight' });
  expect(events.rejected).not.toHaveBeenCalled();
});

it('WRK-04 AK8: with text added to an open note after the start should put it into a hidden one', async () => {
  const { session } = await openMira();
  const open = createNote(session);
  write(session, open, 'open');
  await pass();
  server.rules = [lockedByRound];

  write(session, open, 'open and hidden');
  begin();
  await pass();

  const [hidden] = rounds.saved.values();
  expect(textOf(session, open)).toBe('open');
  expect(hidden?.id).not.toBe(open);
  expect(hidden?.content).toEqual(richText('and hidden'));
  expect(session.state.keptTexts).toEqual([]);
});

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
    operations: [
      {
        op: 'create',
        object,
        kind: 'text',
        props: { x: 0, y: 0, order: 'V00000', width: 100, sizing: 'auto' } as never,
      },
    ],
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

/** Writes offline, while the round ends for the others. */
async function comeLate({ session }: TestTab, change: () => void): Promise<void> {
  await pass();
  server.disconnect();
  change();
  reveal();
  await pass(2_000);
  server.isReachable = true;
  session.reconnect();
  await pass();
}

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

/** The browser takes everything but texts to keep. */
function refuseTexts({ queue }: TestTab): void {
  const save = queue.save.bind(queue);
  vi.spyOn(queue, 'save').mockImplementation((change) =>
    change.keep === undefined ? save(change) : Promise.reject(new Error('The disk is full')),
  );
}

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

  const content = server.board.state.objects.get(note)?.texts.text?.content;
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

/** The selection the others have received last from Mira. */
function shownSelection(tab: TestTab): readonly Id[] {
  return tab.session.state.people.find(({ name }) => name === 'Mira')?.presence.selection ?? [];
}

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
  const writeNow = vi.fn<(serialize: (most: number) => string) => void>();
  const historyStore = { read: () => undefined, write: vi.fn(), writeNow, close: vi.fn() };
  const { session } = await openTab(server, { ports: { openSocket, historyStore } });
  await pass();
  await vi.dynamicImportSettled();
  begin({ names: 'anonymous' });
  const note = createNote(session);
  write(session, note, 'mine');
  await pass();

  reveal();
  await pass(2_000);

  expect(writeNow).toHaveBeenCalledOnce();
  expect(writeNow.mock.calls[0]?.[0](Infinity)).not.toContain(note);
});

it('with names shown should leave the selection alone at the reveal', async () => {
  const { session, events } = await openMira();
  begin();
  write(session, createNote(session), 'mine');
  await pass();

  reveal();
  await pass(2_000);

  expect(events.unnamed).not.toHaveBeenCalled();
});

it('WRK-05 AK3: with a refusal and no names should ask after the reveal instead of keeping the text', async () => {
  const { session, events } = await openMira();
  begin({ names: 'anonymous' });
  rounds.answer = () => ({ status: 'limit_reached' });
  write(session, createNote(session), 'one too many');
  await pass();

  reveal();
  await pass(2_000);

  expect(events.rejected).toHaveBeenCalledWith('limit_reached');
  expect(session.state.keptTexts).toEqual([]);
  expect(session.state.lateNotes).toMatchObject([{ draft: { content: richText('one too many') } }]);
});

it('with a late note should keep the id under which it is added', async () => {
  const tab = await openMira();
  begin();
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'too late');
  });

  const [late] = tab.session.state.lateNotes;

  expect(late?.addedAs).not.toBeNull();
  expect(late?.addedAs).not.toBe(late?.draft.id);
  expect([...tab.hiddenNotes.notes.values()]).toMatchObject([{ addedAs: late?.addedAs }]);
});

it('with an id that belongs to something else should send the note under a new one', async () => {
  const { session } = await openMira();
  begin();
  const refused: Id[] = [];
  rounds.answer = ({ id }) => {
    if (refused.length === 0) refused.push(id);
    return refused.includes(id) ? { status: 'invalid' } : {};
  };
  const taken = createNote(session);
  write(session, taken, 'mine');

  await pass();
  await vi.dynamicImportSettled();
  await pass();

  const saved = [...rounds.saved.values()];
  expect(saved.map(({ content }) => content)).toEqual([richText('mine')]);
  expect(saved[0]?.id).not.toBe(taken);
  expect(session.view.get(taken)).toBeUndefined();
  expect(session.state.keptTexts).toEqual([]);
});

it('with a note the server refuses again and again should keep its text in the end', async () => {
  const { session } = await openMira();
  begin();
  rounds.answer = () => ({ status: 'invalid' });
  write(session, createNote(session), 'odd');

  await pass();
  await vi.dynamicImportSettled();
  await pass();

  expect(session.view.size).toBe(0);
  expect(session.state.keptTexts).toMatchObject([{ content: richText('odd') }]);
});

it('with a note the server refuses should keep its text', async () => {
  const { session } = await openMira();
  begin();
  rounds.answer = () => ({ status: 'limit_reached' });

  const note = createNote(session);
  write(session, note, 'one too many');
  await pass();

  expect(session.view.get(note)).toBeUndefined();
  expect(session.state.keptTexts).toMatchObject([
    { cause: 'limit_reached', content: richText('one too many') },
  ]);
});

it.each([
  ['its text stored', () => undefined, 0],
  ['its text impossible to store', refuseTexts, 1],
])(
  'WRK-05 AK3: with a note the server refuses and %s should have it in one place at least',
  async (_case, prepare, left) => {
    const tab = await openMira();
    begin();
    prepare(tab);
    rounds.answer = () => ({ status: 'limit_reached' });

    write(tab.session, createNote(tab.session), 'one too many');
    await pass();

    expect(tab.session.state.keptTexts).toMatchObject([{ content: richText('one too many') }]);
    expect(tab.hiddenNotes.notes.size).toBe(left);
  },
);

it('WRK-06 AK2: with two new notes after the reveal should ask about both', async () => {
  const tab = await openMira();
  begin();

  await comeLate(tab, () => {
    for (const text of ['one', 'two']) write(tab.session, createNote(tab.session), text);
  });

  const texts = tab.session.state.lateNotes.map(({ draft }) => draft.content);
  expect(texts).toEqual([richText('one'), richText('two')]);
});

it('WRK-06 AK2: with the page loaded again before the answer should ask under the same id', async () => {
  const tab = await openMira();
  begin();
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'too late');
  });
  const [before] = tab.session.state.lateNotes;
  tab.session.stop();

  const { session } = await openMira(tab);
  await pass();

  expect(before?.addedAs).toEqual(expect.any(String));
  expect(session.state.lateNotes).toMatchObject([{ addedAs: before?.addedAs }]);
});

it('WRK-06 AK2: with a note deleted while the others got to see it should delete it for all', async () => {
  const tab = await openMira();
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();

  await comeLate(tab, () => {
    tab.session.perform({ operations: [{ op: 'delete', object: note }] });
  });
  const wasRevealed = server.board.entries.length > 0;
  await pass();

  expect(wasRevealed).toBe(true);
  expect(server.board.state.objects.has(note)).toBe(false);
});

it('ZUS-05 AK2: with a revealed note somebody else has changed should keep the later text instead of replacing theirs', async () => {
  const [tab, other] = [await openMira(), await openJonas()];
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();
  server.disconnect();
  write(tab.session, note, 'second');
  reveal();
  await pass(2_000);
  server.isReachable = true;
  other.session.reconnect();
  await pass(100);
  write(other.session, note, 'theirs');
  await pass(100);

  tab.session.reconnect();
  await pass();

  expect(textOf(tab.session, note)).toBe('theirs');
  expect(tab.session.state.keptTexts).toMatchObject([
    { object: note, cause: 'changed', content: richText('second') },
  ]);
});

it('WRK-05 AK3: with the own note being written and moved at an anonymous reveal should tell neither', async () => {
  const [first, second] = [await openMira(), await openJonas()];
  const open = createNote(first.session, 900);
  await pass();
  begin({ names: 'anonymous' });
  const note = createNote(first.session);
  write(first.session, note, 'mine');
  const moving = { objects: [open, note], dx: 1, dy: 1 };
  first.session.showPresence({ writing: note, moving });
  await pass();
  reveal();
  await pass(2_000);

  first.session.showPresence({ pointer: { x: 1, y: 1 } });
  await pass(1_500);

  const shown = second.session.state.people.find(({ name }) => name === 'Mira')?.presence;
  expect(shown).toMatchObject({ pointer: { x: 1, y: 1 }, writing: null, moving: null });
});
