import { expect, it } from 'vitest';
import { Expiry } from './expiry';

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 25);
const [mira, aylin, board] = ['mira', 'aylin', 'board'];

it.each([
  ['a change', 'createdAt'],
  ['a text', 'at'],
  ['a picture', 'addedAt'],
])('ZUG-03: with %s of somebody else older than 30 days should let it go', (_name, field) => {
  const expiry = new Expiry(mira, now);

  expect(expiry.hasToGo(aylin, board, { [field]: now - 30 * day - 1 })).toBe(true);
  expect(expiry.hasToGo(aylin, board, { [field]: now - 30 * day })).toBe(false);
});

it.each([null, 'text', {}, { createdAt: 'yesterday' }])(
  'ZUG-03: with %j of somebody else should let it go, because nobody can use it',
  (value) => {
    expect(new Expiry(mira, now).hasToGo(aylin, board, value)).toBe(true);
  },
);

it('ZUS-05: with own work older than 30 days should keep it and name its board once', () => {
  const expiry = new Expiry(mira, now);

  const isGone = [31, 40, 2].map((days) =>
    expiry.hasToGo(mira, days === 2 ? 'young' : board, { createdAt: now - days * day }),
  );

  expect(isGone).toEqual([false, false, false]);
  expect([...expiry.ownBoards]).toEqual([board]);
});

it('ZUS-05: with own work without a readable age should keep it', () => {
  expect(new Expiry(mira, now).hasToGo(mira, board, {})).toBe(false);
});
