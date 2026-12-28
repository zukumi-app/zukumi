import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lastWrites, LastWrites } from '../connection/last-writes';
import { MemoryDatabase, newId, stubBrowserStorage } from '../connection/test-support';
import { openBrowserHiddenNotes } from './browser-hidden-notes';
import type { StoredHiddenNote } from './hidden-storage';

const openDB = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('idb', () => ({ openDB }));

const [person, board, round, id] = [newId(), newId(), newId(), newId()];
const versionOf = (version: number): StoredHiddenNote => ({
  draft: {
    ...{ round, id, version, place: { x: 0, y: 0 }, content: null },
    look: { format: 'normal', scale: 1, color: 'straw' },
  },
  ...{ wasSaved: false, names: 'shown', createdAt: 1, addedAs: null },
});

beforeEach(() => {
  stubBrowserStorage();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  openDB.mockResolvedValue(new MemoryDatabase());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const open = () => openBrowserHiddenNotes(person, board);

it('WRK-05: with an earlier version confirmed in another tab should keep the newer one', async () => {
  const writing = await open();
  await writing.save({ put: [versionOf(1)] });
  const other = await open();
  await other.load();
  await writing.save({ put: [versionOf(2)] });

  await other.save({ remove: [id] });

  expect(await (await open()).load()).toEqual([versionOf(2)]);
});

it('WRK-05: with the latest version confirmed should forget the note', async () => {
  const writing = await open();
  await writing.save({ put: [versionOf(1)] });

  await writing.save({ remove: [id] });

  expect(await (await open()).load()).toEqual([]);
});

const contentOf = (text: string) => ({
  ...{ type: 'doc' as const },
  content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
});
const noteWith = (text: string): StoredHiddenNote => ({
  ...versionOf(2),
  draft: { ...versionOf(2).draft, content: contentOf(text) },
});

/**
 * The page goes away while the note is being removed. Only the copy of that is left, and the browser
 * still has what is given.
 */
async function leaveWhileRemoving(
  tab: Awaited<ReturnType<typeof open>>,
  stored: StoredHiddenNote,
): Promise<void> {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'hidden' }));
  const removing = tab.save({ remove: [id] });
  const left = lastWrites(person, board);
  await removing;
  await (await open()).save({ put: [stored] });
  new LastWrites().begin(left);
}

it('WRK-04 AK7: with the page closed while removing should keep another text under the same version', async () => {
  const first = await open();
  await first.save({ put: [noteWith('first')] });

  await leaveWhileRemoving(first, noteWith('second'));

  expect(await (await open()).load()).toEqual([noteWith('second')]);
});

it('WRK-05: with the page closed while removing should forget the same text on the next visit', async () => {
  const first = await open();
  await first.save({ put: [noteWith('first')] });

  await leaveWhileRemoving(first, noteWith('first'));

  expect(await (await open()).load()).toEqual([]);
});

it.each([
  ['the same version', 2, [noteWith('first')]],
  ['a later version', 3, []],
])(
  'WRK-04 AK7: with a removal copied without content for %s should only forget what is older',
  async (_case, removed, left) => {
    await (await open()).save({ put: [noteWith('first')] });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'hidden' }));
    new LastWrites().begin([{ key: [person, board, 'hidden', id], value: { removed } }]);

    expect(await (await open()).load()).toEqual(left);
  },
);

it('WRK-04 AK7: with another text under the same version from another tab should keep it', async () => {
  const [first, second] = [await open(), await open()];
  await first.save({ put: [noteWith('first')] });
  await second.save({ put: [noteWith('second')] });

  await first.save({ remove: [id] });

  expect(await (await open()).load()).toEqual([noteWith('second')]);
});
