import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { countPictures, expirePictures, forgetPictures } from '../media/browser-pictures';
import {
  countHiddenNotes,
  expireHiddenNotes,
  forgetHiddenNotes,
} from '../rounds/expiring-hidden-notes';
import { countWaiting, expireKeptWork, forgetPerson } from './kept-work';
import { MemoryDatabase, stubBrowserStorage } from './test-support';

const openDB = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('idb', () => ({ openDB }));
vi.mock('../media/browser-pictures');
vi.mock('../rounds/expiring-hidden-notes');

let database: MemoryDatabase;
let browser: ReturnType<typeof stubBrowserStorage>;

beforeEach(() => {
  database = new MemoryDatabase();
  openDB.mockResolvedValue(database);
  browser = stubBrowserStorage();
  vi.mocked(countPictures).mockResolvedValue(0);
  vi.mocked(countHiddenNotes).mockResolvedValue(0);
  for (const storage of [forgetPictures, forgetHiddenNotes, expirePictures, expireHiddenNotes]) {
    vi.mocked(storage).mockResolvedValue();
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const change = (id: string) => ({ createdAt: 1, transaction: { id } });

it('ZUG-03 AK1: with changes, pictures and hidden notes waiting should count those of this person on all boards', async () => {
  vi.mocked(countPictures).mockResolvedValue(3);
  vi.mocked(countHiddenNotes).mockResolvedValue(4);
  await database.queue.put(change('one'), ['pia', 'garden', 'tab', 0]);
  await database.queue.put(change('two'), ['pia', 'kitchen', 'tab', 0]);
  await database.queue.put(change('three'), ['mira', 'garden', 'tab', 0]);

  expect(await countWaiting('pia')).toBe(2 + 3 + 4);
  expect(database.close).toHaveBeenCalledOnce();
});

it('ZUG-03 AK1: with a copy of a stored change should count it once, and one that is only a copy as well', async () => {
  await database.queue.put(change('one'), ['pia', 'garden', 'tab', 0]);
  browser.copy(['pia', 'garden', 'queue', 'tab', 0], change('one'));
  browser.copy(['pia', 'garden', 'queue', 'tab', 1], change('two'));
  browser.copy(['pia', 'garden', 'texts', 'text'], { at: 1 });

  expect(await countWaiting('pia')).toBe(2 + 1);
});

it('ZUG-03 AK1: with kept texts should count those of this person on all boards, each once', async () => {
  await database.texts.put({ at: 1 }, ['pia', 'garden', 'stored']);
  await database.texts.put({ at: 1 }, ['pia', 'kitchen', 'given up']);
  await database.texts.put({ at: 1 }, ['mira', 'garden', 'other']);
  browser.copy(['pia', 'garden', 'texts', 'stored'], { at: 1 });
  browser.copy(['pia', 'garden', 'texts', 'copied'], { at: 1 });
  browser.copy(['pia', 'kitchen', 'texts', 'given up'], { removed: 'given up' });

  expect(await countWaiting('pia')).toBe(2);
});

it('ZUG-03 AK1: with a change given up on leaving should not count it, but what has taken its place', async () => {
  await database.queue.put(change('given up'), ['pia', 'garden', 'tab', 0]);
  await database.queue.put(change('newer'), ['pia', 'garden', 'tab', 1]);
  browser.copy(['pia', 'garden', 'queue', 'tab', 0], { removed: 'given up' });
  browser.copy(['pia', 'garden', 'queue', 'tab', 1], { removed: 'earlier' });
  browser.copy(['pia', 'garden', 'queue', 'tab', 2], { removed: 'gone already' });

  expect(await countWaiting('pia')).toBe(1);
});

it('ZUG-03 AK1: with a person forgotten should leave nothing of them and everything of others', async () => {
  for (const person of ['pia', 'mira']) {
    await database.queue.put(change('one'), [person, 'garden', 'tab', 0]);
    await database.texts.put({ at: 1 }, [person, 'kitchen', 'text']);
    browser.copy([person, 'garden', 'queue', 'tab', 1], change('two'));
    browser.copy([person, 'garden', 'texts', 'other'], { at: 1 });
  }

  const isForgotten = await forgetPerson('pia');

  expect(isForgotten).toBe(true);
  expect(database.keys).toEqual(['mira garden tab 0', 'mira kitchen text']);
  expect(browser.copies()).toEqual(['mira garden queue tab 1', 'mira garden texts other']);
  expect(database.close).toHaveBeenCalledOnce();
});

it('ZUS-05: with old work in this browser should remove that of others and name the own boards', async () => {
  const now = Date.UTC(2026, 11, 25);
  await database.queue.put(change('old'), ['pia', 'garden', 'tab', 0]);
  await database.queue.put(change('old'), ['mira', 'garden', 'tab', 0]);
  await database.texts.put({ at: 1 }, ['mira', 'kitchen', 'text']);

  const ownBoards = await expireKeptWork('pia', now);

  expect(ownBoards).toEqual(['garden']);
  expect(database.keys).toEqual(['pia garden tab 0']);
});
