import { expect, it } from 'vitest';
import { hasSeenResult, rememberSeenResult } from './seen-result';

function storage() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

it('WRK-07: with a result put away should know it after a reload', () => {
  const browser = storage();

  rememberSeenResult(browser, 'vote');

  expect(hasSeenResult(browser, 'vote')).toBe(true);
});

it('WRK-07: with the result of a later vote should show that one', () => {
  const browser = storage();

  rememberSeenResult(browser, 'vote');

  expect(hasSeenResult(browser, 'next vote')).toBe(false);
});
