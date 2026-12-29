import { afterEach, expect, it, vi } from 'vitest';
import { chooseEarly, earlyChoice, takeEarlyChoice } from './early-choice';

afterEach(() => {
  vi.restoreAllMocks();
  takeEarlyChoice();
});

it('SPR-02 AK2: with several choices should keep all of them until somebody signs in', () => {
  chooseEarly({ language: 'de' });
  chooseEarly({ colorScheme: 'dark' });

  expect(takeEarlyChoice()).toEqual({ language: 'de', colorScheme: 'dark' });
  expect(earlyChoice()).toEqual({});
});

it('SPR-02 AK2: with the storage of the tab full should still know the choice', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });

  chooseEarly({ language: 'de' });

  expect(earlyChoice()).toEqual({ language: 'de' });
});

it.each([
  ['a language that is not offered', '{"language":"tlh"}'],
  ['a damaged text', '{"language":'],
  ['nothing in it', ''],
])('SPR-02 AK2: with %s in the storage should go on as without a choice', (_case, stored) => {
  sessionStorage.setItem('zukumi-early-choice', stored);

  expect(earlyChoice()).toEqual({});
  expect(takeEarlyChoice()).toEqual({});
});
