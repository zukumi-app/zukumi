import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { recentItems, rememberItem } from '../palette/recent-items';
import { ownHabits } from './habits';
import { signedIn, somebody } from './test-support';

vi.mock('./session', async () => ({
  currentMe: (await import('./test-support')).signedIn,
}));

let device: Record<string, unknown>;

/** Like the browser, which lists what it keeps and nothing else. */
function emptyStorage(): Record<string, unknown> {
  const storage: Record<string, unknown> = {};
  return Object.defineProperties(storage, {
    getItem: { value: (key: string) => storage[key] ?? null },
    setItem: { value: (key: string, value: string) => Reflect.set(storage, key, value) },
  });
}

beforeEach(() => {
  device = emptyStorage();
  vi.stubGlobal('localStorage', device);
});

afterEach(() => {
  signedIn.value = null;
  vi.unstubAllGlobals();
});

it('ZUG-03: with somebody else signed in after a session has run out should not pass on habits', () => {
  signedIn.value = somebody('mira');
  rememberItem(ownHabits, 'timer');

  signedIn.value = somebody('aylin');

  expect(recentItems(ownHabits)).toEqual([]);
});

it('ZUG-03: with the same person signed in again should still know their habits', () => {
  signedIn.value = somebody('mira');
  rememberItem(ownHabits, 'timer');
  signedIn.value = somebody('aylin');
  rememberItem(ownHabits, 'help');

  signedIn.value = somebody('mira');

  expect(recentItems(ownHabits)).toEqual(['timer']);
});

it('ZUG-03: with nobody signed in should keep nothing', () => {
  rememberItem(ownHabits, 'timer');

  expect(Object.keys(device)).toEqual([]);
});
