import { beforeEach, expect, it, vi } from 'vitest';
import { newId } from '../connection/test-support';
import { begunInTab } from './begun-texts';

const [person, board] = [newId(), newId()];
const text = { object: newId(), field: 'text', text: 'Hello', draft: null };
let stored: Map<string, string>;

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUS-05: with first characters left should find them again on the same board only', () => {
  begunInTab(person, board).write([text]);

  expect(begunInTab(person, board).read()).toEqual([text]);
  expect(begunInTab(person, newId()).read()).toEqual([]);
  expect(begunInTab(newId(), board).read()).toEqual([]);
});

it('ZUS-05: with nothing left to keep should leave no trace', () => {
  const storage = begunInTab(person, board);
  storage.write([text]);

  storage.write([]);

  expect(stored.size).toBe(0);
});

it.each(['{', '[{"object":1}]'])(
  'ZUS-05: with "%s" in the storage should begin with nothing',
  (value) => {
    stored.set(`zukumi-begun/${person}/${board}`, value);

    expect(begunInTab(person, board).read()).toEqual([]);
  },
);
