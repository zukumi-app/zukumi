import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  MemoryDatabase,
  mira,
  newId,
  noteProps,
  openTab,
  pass,
  stubBrowserStorage,
  type TestTab,
} from '../connection/test-support';
import { openBrowserHiddenNotes } from './browser-hidden-notes';
import {
  begin,
  createNote,
  reveal,
  richText,
  rounds,
  server,
  startServers,
  textOf,
  write,
} from './test-support/hidden-session';

const openDB = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('idb', () => ({ openDB }));

const [person, board] = [newId(), newId()];

beforeEach(() => {
  stubBrowserStorage();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  openDB.mockResolvedValue(new MemoryDatabase());
  return startServers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** Every tab has the storage of the same browser. The board loads even if live updates do not. */
async function openInBrowser(): Promise<TestTab> {
  const hiddenStorage = await openBrowserHiddenNotes(person, board);
  const openSocket = rounds.behind(server.socketFor(mira, 0));
  const loadDocument = () => Promise.resolve(server.board.document());
  const tab = await openTab(server, { ports: { openSocket, loadDocument, hiddenStorage } });
  await pass();
  await vi.dynamicImportSettled();
  return tab;
}

it('WRK-05: should save both texts when two tabs have written offline in one note and were closed', async () => {
  const first = await openInBrowser();
  begin();
  const note = createNote(first.session);
  write(first.session, note, 'start');
  await pass();
  const second = await openInBrowser();
  server.disconnect();
  write(first.session, note, 'start, first');
  write(second.session, note, 'start, second');
  await pass();
  first.session.stop();
  second.session.stop();
  await pass();
  server.isReachable = true;

  const { session } = await openInBrowser();
  await pass(2_000);
  await vi.dynamicImportSettled();
  await pass(2_000);

  const texts = [...session.view.ids()].map((id) => textOf(session, id));
  expect(texts).toHaveLength(2);
  expect(new Set(texts)).toEqual(new Set(['start, first', 'start, second']));
});

it('WRK-06 AK2: should still ask about the second text when two tabs went on from the same draft and the first was added', async () => {
  const closed = await openInBrowser();
  begin({ names: 'withheld' });
  await pass();
  server.disconnect();
  const note = createNote(closed.session);
  write(closed.session, note, 'start');
  await pass();
  closed.session.stop();
  await pass();
  const [first, second] = [await openInBrowser(), await openInBrowser()];
  write(first.session, note, 'start, first');
  write(second.session, note, 'start, second');
  reveal();
  await pass(2_000);
  server.isReachable = true;
  first.session.reconnect();
  await pass(2_000);
  const [late] = first.session.state.lateNotes;
  if (late === undefined || late.addedAs === null) throw new Error('Nobody has been asked');

  first.session.perform({
    operations: [{ op: 'create', object: late.addedAs, kind: 'note', props: noteProps() }],
  });
  await pass();
  second.session.reconnect();
  await pass(2_000);

  expect(late.draft.content).toEqual(richText('start, first'));
  const asked = second.session.state.lateNotes;
  expect(asked).toMatchObject([{ draft: { content: richText('start, second') } }]);
  // Otherwise the text would count as added and be gone with the answer of the person.
  expect(asked.map((other) => second.session.isAdded(other))).toEqual([false]);
});

it('WRK-05: should leave a note alone while the person writes in it when another draft of it is left', async () => {
  const first = await openInBrowser();
  begin();
  const note = createNote(first.session);
  write(first.session, note, 'start');
  await pass();
  const second = await openInBrowser();
  server.disconnect();
  write(first.session, note, 'start, first');
  write(second.session, note, 'start, second');
  await pass();
  first.session.stop();
  second.session.stop();
  await pass();
  const { session } = await openInBrowser();
  const texts = () => new Set([...session.view.ids()].map((id) => textOf(session, id)));

  session.showPresence({ writing: note });
  server.isReachable = true;
  session.reconnect();
  await pass(2_000);
  const whileWriting = texts();
  write(session, note, 'start, first, more');
  await pass(2_000);
  session.showPresence({ writing: null });
  await pass(2_000);
  await vi.dynamicImportSettled();
  await pass(2_000);

  expect(whileWriting).toEqual(new Set(['start, first']));
  expect(texts()).toEqual(new Set(['start, first, more', 'start, second']));
});
