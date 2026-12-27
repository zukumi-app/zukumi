import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
