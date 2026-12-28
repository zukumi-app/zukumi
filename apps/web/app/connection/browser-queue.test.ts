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
