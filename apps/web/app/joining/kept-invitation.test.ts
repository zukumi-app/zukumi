import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetHabits } from '../session/tab-data';
import { forgetInvitation, keepInvitation, keptInvitation } from './kept-invitation';

/** One storage for each tab, which a reload leaves as it is. */
function openTab(): void {
  const stored = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
}

beforeEach(openTab);
afterEach(() => {
  forgetInvitation();
  vi.unstubAllGlobals();
});

it('ZUG-06 AK1: with a link opened should keep its secret for the tab, and the newest one', () => {
  keepInvitation('first');
  keepInvitation('second');

  expect(keptInvitation()).toBe('second');
});

it('ZUG-06 AK1: with another tab should know nothing of the link', () => {
  keepInvitation('first');

  openTab();

  expect(keptInvitation()).toBeNull();
});

it('ZUG-06 AK1: with the secret forgotten should not find it again', () => {
  keepInvitation('first');

  forgetInvitation();

  expect(keptInvitation()).toBeNull();
});

it('ZUG-06 AK1: with no room in the storage of the tab should still know the newest secret', () => {
  keepInvitation('first');
  vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });

  keepInvitation('second');

  expect(keptInvitation()).toBe('second');
});

it('ZUG-03 AK1: with the person signed out should not keep the secret for the next one', () => {
  vi.stubGlobal('localStorage', {});
  vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  keepInvitation('first');

  forgetHabits('mira');

  expect(keptInvitation()).toBeNull();
});
