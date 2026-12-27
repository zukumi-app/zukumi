import type { DBSchema, IDBPDatabase } from 'idb';
import { beforeEach, expect, it, vi } from 'vitest';
import { withDatabase } from './with-database';

const close = vi.fn();
const database = { close } as unknown as IDBPDatabase<DBSchema>;
const open = () => Promise.resolve(database);

beforeEach(() => {
  close.mockReset();
  vi.stubGlobal('indexedDB', {});
  return () => {
    vi.unstubAllGlobals();
  };
});

it('with a database that opens should answer what was found there and close it', async () => {
  const found = await withDatabase(open, () => Promise.resolve(3), 0);

  expect(found).toBe(3);
  expect(close).toHaveBeenCalledOnce();
});

it('with a failure while working should pass it on and still close the database', async () => {
  const failure = new Error('No room');

  await expect(withDatabase(open, () => Promise.reject(failure), 0)).rejects.toBe(failure);

  expect(close).toHaveBeenCalledOnce();
});

it('with a browser without any database should answer as if nothing was there', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const refuse = () => Promise.reject(new ReferenceError('indexedDB is not defined'));

  expect(await withDatabase(refuse, () => Promise.resolve(3), 0)).toBe(0);
});
