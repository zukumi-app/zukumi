import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi, type Mock } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { Connection, type ConnectionSocket } from '../src/live/connection.ts';
import type { Session } from '../src/identity/sessions.ts';
import { HiddenNotes } from '../src/rounds/hidden-notes.ts';
import { OwnNotes } from '../src/rounds/own-notes.ts';
import { richText } from './support/changes.ts';
import type { LiveConnection } from './support/live.ts';
import { hiddenNote, save } from './support/rounds.ts';
import { accountOf, signIn } from './support/server.ts';
import {
  first,
  join,
  jonas,
  reset,
  reveal,
  runningRound,
  second,
  setUp,
  tearDown,
  untilRevealed,
} from './support/round-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

/** Another tab of the writer, on the other instance. */
async function tabElsewhere(board: Id): Promise<LiveConnection> {
  jonas.url = first.url;
  onTestFinished(() => {
    jonas.url = second.url;
  });
  const tab = await join(jonas, board);
  jonas.url = second.url;
  await tab.next('own_hidden_notes');
  return tab;
}

function idsIn(tab: LiveConnection): readonly Id[] {
  return (tab.of('own_hidden_notes').at(-1)?.notes ?? []).map(({ id }) => id);
}

function untilOnly(tab: LiveConnection, ids: readonly Id[]): Promise<true> {
  const wanted = ids.toSorted();
  return tab.until('a list with exactly these notes', () =>
    JSON.stringify(idsIn(tab).toSorted()) === JSON.stringify(wanted) ? true : undefined,
  );
}

function lists({ mock }: Mock<ConnectionSocket['send']>): readonly string[] {
  return mock.calls
    .map(([data]) => data.toString())
    .filter((text) => text.includes('own_hidden_notes'));
}

it('WRK-04 AK7: with a note written, changed and deleted on another instance should follow in the other tab', async () => {
  const { board, round, writer } = await runningRound();
  const tab = await tabElsewhere(board);
  const note = hiddenNote(round);

  await save(writer, note);
  await untilOnly(tab, [note.id]);
  const content = richText('Changed');
  await save(writer, { ...note, version: 2, content });
  await tab.next('own_hidden_notes', ({ notes }) => notes.some(({ version }) => version === 2));
  await save(writer, { ...note, version: 3, content: null });

  await untilOnly(tab, []);
  expect(tab.of('own_hidden_notes').flatMap(({ notes }) => notes)).toContainEqual({
    ...note,
    version: 2,
    content,
    frame: null,
  });
});

it('WRK-04 AK3: with a note written on another instance should tell nobody else', async () => {
  const { board, round, reader, writer } = await runningRound();
  const tab = await tabElsewhere(board);
  const note = hiddenNote(round);

  await save(writer, note);

  await untilOnly(tab, [note.id]);
  expect(reader.of('own_hidden_notes').flatMap(({ notes }) => notes)).toEqual([]);
});

it('WRK-05 AK2: with an anonymous round should not tell another session of the same person', async () => {
  const { board, round, writer } = await runningRound({ names: 'anonymous' });
  const tab = await tabElsewhere(board);
  const other = await join(await signIn(first.url, 'jonas'), board);
  const note = hiddenNote(round);

  await save(writer, note);

  await untilOnly(tab, [note.id]);
  expect(other.of('own_hidden_notes').flatMap(({ notes }) => notes)).toEqual([]);
});

it('WRK-04 AK7: with a new note in the same tab while its list is read should never send a list without it', async () => {
  const { board, round, writer } = await runningRound();
  const tab = await tabElsewhere(board);
  const notes = first.app.get(HiddenNotes);
  const read = notes.ownOf.bind(notes);
  const [isRead, goOn] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const reading = vi.spyOn(notes, 'ownOf').mockImplementationOnce(async (...of) => {
    const own = await read(...of);
    isRead.resolve(undefined);
    await goOn.promise;
    return own;
  });
  onTestFinished(() => {
    reading.mockRestore();
  });
  const [elsewhere, here] = [hiddenNote(round), hiddenNote(round, { place: { x: 500, y: 100 } })];
  await save(writer, elsewhere);
  await isRead.promise;

  await save(tab, here);
  const before = tab.of('own_hidden_notes').length;
  goOn.resolve(undefined);

  await untilOnly(tab, [elsewhere.id, here.id]);
  const later = tab.of('own_hidden_notes').slice(before);
  expect(later.map(({ notes: list }) => list.some(({ id }) => id === here.id))).not.toContain(
    false,
  );
});

it('WRK-04: with a reveal the room has not heard of should send no list', async () => {
  const { board, round, writer } = await runningRound();
  await save(writer, hiddenNote(round));
  const stored = await first.database
    .selectFrom('round')
    .selectAll()
    .where('id', '=', round)
    .executeTakeFirstOrThrow();
  const socket = {
    ...{ OPEN: 1, readyState: 1, bufferedAmount: 0, on: vi.fn<ConnectionSocket['on']>() },
    ...{ pause: vi.fn<() => void>(), resume: vi.fn<() => void>(), ping: vi.fn<() => void>() },
    ...{ close: vi.fn<() => void>(), terminate: vi.fn<() => void>() },
    send: vi.fn<ConnectionSocket['send']>(),
  };
  const session: Session = {
    ...{ hash: Buffer.alloc(32), secret: Buffer.alloc(32), role: 'member', board: null },
    person: { id: accountOf('jonas'), name: 'Jonas', color: 'violet', label: null },
    ...{ organization: randomUUID(), expiresAt: new Date(0), awaitsLanguage: false },
  };
  const connection = new Connection(socket, session, 'edit');
  onTestFinished(() => {
    connection.release();
  });
  connection.enter('live');
  const own = new OwnNotes({ database: first.database, notes: first.app.get(HiddenNotes) });
  await own.greet(connection, stored);
  expect(lists(socket.send)).toHaveLength(1);
  await reveal(board, round);
  await untilRevealed(round);

  await own.compare(stored, [connection]);
  await own.tell(stored, [connection]);

  expect(lists(socket.send)).toHaveLength(1);
});
