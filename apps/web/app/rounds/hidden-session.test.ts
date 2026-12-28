import { kinds } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { newId, noteProps, pass } from '../connection/test-support';
import { lockedByRound } from './test-support';
import {
  server,
  rounds,
  startServers,
  openMira,
  begin,
  richText,
  createNote,
  shapeProps,
  stackProps,
  stackWith,
  write,
  textOf,
  edges,
} from './test-support/hidden-session';

beforeEach(startServers);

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
