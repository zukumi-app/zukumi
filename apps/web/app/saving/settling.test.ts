import { expect, it } from 'vitest';
import { isSettling, settle } from './settling';

it('ZUS-04 AK3: with a change on its way to the board should lock only this one until it is there', async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();

  const settled = settle('first', async () => {
    await promise;
  });

  expect([isSettling('first'), isSettling('second')]).toEqual([true, false]);
  resolve(undefined);
  await settled;
  expect(isSettling('first')).toBe(false);
});

it('ZUS-04 AK3: with a change that could not be applied should offer it again', async () => {
  const settled = settle('first', () => Promise.reject(new Error('offline')));

  await expect(settled).rejects.toThrow('offline');
  expect(isSettling('first')).toBe(false);
});
