import type { Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lockName } from './browser-queue';
import { expireQueue } from './expire-queue';
import { Expiry } from './expiry';
import { MemoryDatabase, stubBrowserStorage } from './test-support';

const openDB = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('idb', () => ({ openDB }));

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 25);
const [old, fresh] = [now - 31 * day, now - 29 * day];
const [mira, jonas] = ['mira', 'jonas'];

let database: MemoryDatabase;
let browser: ReturnType<typeof stubBrowserStorage>;

beforeEach(() => {
  database = new MemoryDatabase();
  openDB.mockResolvedValue(database);
  browser = stubBrowserStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const change = (createdAt: number, id = 'change') => ({ createdAt, transaction: { id } });

/** Looks through everything for Mira, who is signed in. Answers where her own work waits too long. */
async function expire(): Promise<Id[]> {
  const expiry = new Expiry(mira, now);
  await expireQueue(expiry);
  return [...expiry.ownBoards];
}

it('ZUS-05: with changes and texts of somebody else should remove what is older than 30 days', async () => {
  await database.queue.put(change(old), [jonas, 'garden', 'tab', 0]);
  await database.queue.put(change(fresh), [jonas, 'garden', 'tab', 1]);
  await database.texts.put({ at: old }, [jonas, 'garden', 'old']);
  await database.texts.put({ at: fresh }, [jonas, 'garden', 'fresh']);

  const ownBoards = await expire();

  expect(database.keys).toEqual(['jonas garden tab 1', 'jonas garden fresh']);
  expect(ownBoards).toEqual([]);
  expect(database.close).toHaveBeenCalledOnce();
});

it('ZUS-05: with something of somebody else that has no readable age should remove it', async () => {
  await database.queue.put({ damaged: true }, [jonas, 'garden', 'tab', 0]);
  await database.texts.put('damaged', [jonas, 'garden', 'text']);

  await expire();

  expect(database.keys).toEqual([]);
});

it('ZUS-05: with own work of any age should keep all of it and name the boards where it waits too long', async () => {
  await database.queue.put(change(old), [mira, 'garden', 'tab', 0]);
  await database.queue.put(change(fresh), [mira, 'kitchen', 'tab', 0]);
  await database.texts.put({ at: old }, [mira, 'cellar', 'text']);
  const before = database.keys;

  const ownBoards = await expire();

  expect(database.keys).toEqual(before);
  expect(ownBoards.toSorted()).toEqual(['cellar', 'garden']);
});

it('ZUS-05: with own work in an open tab should look at it without waiting for the tab', async () => {
  await database.queue.put(change(old), [mira, 'garden', 'tab', 0]);
  browser.locks.add(lockName(mira, 'garden', 'tab'));

  expect(await expire()).toEqual(['garden']);
});

it('ZUS-05: with an own change that only exists as a copy should name its board as well', async () => {
  browser.copy([mira, 'garden', 'queue', 'tab', 0], change(old));

  const ownBoards = await expire();

  expect(ownBoards).toEqual(['garden']);
  expect(browser.copies()).toEqual(['mira garden queue tab 0']);
});

it('ZUS-05: with an open tab of somebody else should leave its changes and clear those of closed tabs', async () => {
  await database.queue.put(change(old), [jonas, 'garden', 'open', 0]);
  await database.queue.put(change(old), [jonas, 'garden', 'closed', 0]);
  browser.locks.add(lockName(jonas, 'garden', 'open'));

  await expire();

  expect(database.keys).toEqual(['jonas garden open 0']);
  // Whoever opens the board next can take the other part over.
  await vi.waitFor(() => {
    expect([...browser.locks]).toEqual([lockName(jonas, 'garden', 'open')]);
  });
});

it('ZUS-05: with copies of somebody else should remove the old ones, stored or not', async () => {
  browser.copy([jonas, 'garden', 'queue', 'tab', 0], change(old));
  browser.copy([jonas, 'garden', 'queue', 'tab', 1], change(fresh));
  browser.copy([jonas, 'garden', 'texts', 'old'], { at: old });
  browser.copy([jonas, 'garden', 'texts', 'fresh'], { at: fresh });

  await expire();

  expect(browser.copies()).toEqual(['jonas garden queue tab 1', 'jonas garden texts fresh']);
});

it('ZUS-05: with a change somebody else has given up on leaving should remove it, but not what took its place', async () => {
  await database.queue.put(change(fresh, 'given up'), [jonas, 'garden', 'tab', 0]);
  await database.queue.put(change(fresh, 'newer'), [jonas, 'garden', 'tab', 1]);
  browser.copy([jonas, 'garden', 'queue', 'tab', 0], { removed: 'given up' });
  browser.copy([jonas, 'garden', 'queue', 'tab', 1], { removed: 'earlier' });

  await expire();

  expect(database.keys).toEqual(['jonas garden tab 1']);
  expect(browser.copies()).toEqual([]);
});

it('ZUS-05: with a text given up on leaving should remove that of somebody else and leave the own one', async () => {
  await database.texts.put({ at: fresh }, [jonas, 'garden', 'text']);
  await database.texts.put({ at: fresh }, [mira, 'garden', 'text']);
  browser.copy([jonas, 'garden', 'texts', 'text'], { removed: 'text' });
  browser.copy([mira, 'garden', 'texts', 'text'], { removed: 'text' });

  await expire();

  // The own session finishes that when it opens the board.
  expect(database.keys).toEqual(['mira garden text']);
  expect(browser.copies()).toEqual(['mira garden texts text']);
});

it('ZUS-05: with a text that cannot be removed should keep its mark for the next attempt', async () => {
  await database.texts.put({ at: fresh }, [jonas, 'garden', 'text']);
  browser.copy([jonas, 'garden', 'texts', 'text'], { removed: 'text' });
  const failure = new Error('The disk is full');
  const remove = database.texts.delete.bind(database.texts);
  const transaction = database.transaction.bind(database);
  // No spies, because they would hide a failure that nobody listens to.
  database.texts.delete = () => Promise.reject(failure);
  database.transaction = (names) => ({
    ...transaction(names),
    done: names === 'texts' ? Promise.reject(failure) : Promise.resolve(),
  });

  await expect(expire()).rejects.toBe(failure);
  const kept = browser.copies();
  database.texts.delete = remove;
  database.transaction = transaction;
  await expire();

  expect(kept).toEqual(['jonas garden texts text']);
  expect(database.keys).toEqual([]);
  expect(browser.copies()).toEqual([]);
});

it('ZUS-05: with a database that fails should pass the failure on, close it and give the lock back', async () => {
  await database.queue.put(change(old), [jonas, 'garden', 'tab', 0]);
  const failure = new Error('The disk is full');
  vi.spyOn(database.queue, 'iterate').mockImplementation(() => {
    throw failure;
  });

  await expect(expire()).rejects.toBe(failure);

  expect(database.close).toHaveBeenCalledOnce();
  await vi.waitFor(() => {
    expect(browser.locks.size).toBe(0);
  });
});
