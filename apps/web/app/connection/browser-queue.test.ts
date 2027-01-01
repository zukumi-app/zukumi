import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openBrowserQueue } from './browser-queue';
import { MemoryDatabase, newId, stubBrowserStorage } from './test-support';

const openDB = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('idb', () => ({ openDB }));

const [person, board, closedTab] = [newId(), newId(), newId()];
const orphan = {
  transaction: { id: newId(), operations: [{ op: 'delete' as const, object: newId() }] },
  base: { epoch: newId(), seq: 1 },
  createdAt: 1,
  texts: [],
  conditional: false,
  own: {},
};
let database: MemoryDatabase;
let browser: ReturnType<typeof stubBrowserStorage>;

beforeEach(async () => {
  browser = stubBrowserStorage();
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => undefined });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  database = new MemoryDatabase();
  openDB.mockResolvedValue(database);
  await database.queue.put(orphan, [person, board, closedTab, 0]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('ZUS-04 AK2: with changes of a closed tab not taken over at first should take them over next time', async () => {
  const first = await openBrowserQueue(person, board);
  vi.spyOn(database, 'transaction').mockImplementationOnce(() => {
    throw new Error('The disk is full');
  });
  await expect(first.load()).rejects.toThrow('The disk is full');
  first.close();
  await vi.waitUntil(() => browser.locks.size === 0);

  const second = await openBrowserQueue(person, board);
  const { queued } = await second.load();

  expect(queued).toEqual([orphan]);
});

/** Restores with what the person saw, and moves something else. */
const restoring = {
  ...orphan,
  transaction: {
    id: newId(),
    operations: [
      { op: 'restore' as const, object: newId(), ifUnchangedSince: 4 },
      { op: 'set' as const, object: newId(), props: { x: 1 }, ifUnchangedSince: { x: 4 } },
    ],
  },
};
const [restored, moved] = restoring.transaction.operations;

async function reloaded(): ReturnType<Awaited<ReturnType<typeof openBrowserQueue>>['load']> {
  const page = await openBrowserQueue(person, board);
  const found = await page.load();
  page.close();
  await vi.waitUntil(() => browser.locks.size === 0);
  return found;
}

async function leaveBehind(): Promise<void> {
  const page = await openBrowserQueue(person, board);
  await page.load();
  await page.save({ put: [restoring] });
  page.close();
  await vi.waitUntil(() => browser.locks.size === 0);
}

it('ZUS-04 AK2: with a page of the released version coming next should store what the person saw beside the change', async () => {
  await leaveBehind();

  const stored = await database.queue.getAll();

  expect(stored).toEqual([
    orphan,
    {
      ...restoring,
      transaction: {
        ...restoring.transaction,
        operations: [{ op: 'restore', object: restored?.object }, moved],
      },
      seen: [{ ifUnchangedSince: 4 }, {}],
    },
  ]);
});

it('ZUS-04 AK2: with what the person saw beside a change should put it back, time after time', async () => {
  await leaveBehind();

  expect((await reloaded()).queued).toEqual([orphan, restoring]);
  expect((await reloaded()).queued).toEqual([orphan, restoring]);
});

it('ZUS-04 AK2: with a copy of a page on its way out should put back what the person saw', async () => {
  const { transaction } = restoring;
  browser.copy([person, board, 'queue', newId(), 0], {
    ...restoring,
    transaction: {
      ...transaction,
      operations: [{ op: 'restore', object: restored?.object }, moved],
    },
    seen: [{ ifUnchangedSince: 4 }, {}],
  });

  expect((await reloaded()).queued).toContainEqual(restoring);
});

it('ZUS-04 AK2: with operations an older page has taken out should leave the others as they are', async () => {
  const shortened = {
    ...restoring,
    transaction: { ...restoring.transaction, operations: [moved] },
  };
  await database.queue.put({ ...shortened, seen: [{ ifUnchangedSince: 4 }, {}] }, [
    ...[person, board, closedTab, 1],
  ]);

  expect((await reloaded()).queued).toEqual([orphan, shortened]);
});

it('ZFL-13 AK2: with a creation taken back should keep beside it that comments of others count', async () => {
  const object = newId();
  const deletion = { op: 'delete' as const, object, ifUnchangedSince: 3 };
  const operations = [{ ...deletion, unlessDiscussed: true as const }];
  const undoing = { ...orphan, transaction: { id: newId(), operations } };
  const page = await openBrowserQueue(person, board);
  await page.load();
  await page.save({ put: [undoing] });
  page.close();
  await vi.waitUntil(() => browser.locks.size === 0);

  const stored = await database.queue.getAll();

  expect(stored).toContainEqual({
    ...undoing,
    transaction: { ...undoing.transaction, operations: [deletion] },
    seen: [{ unlessDiscussed: true }],
  });
  expect((await reloaded()).queued).toEqual([orphan, undoing]);
});
