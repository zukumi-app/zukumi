import { expect, it } from 'vitest';
import { useLocks } from './use-locks';

it('with one thing taken should refuse only that one until it is let go', () => {
  const { isLocked, lock } = useLocks();
  const letGo = lock('a');
  const meanwhile = [lock('a'), isLocked('a'), isLocked('b')];

  letGo?.();

  expect(meanwhile).toEqual([null, true, false]);
  expect(isLocked('a')).toBe(false);
});

it('with one of several taken should take none of them', () => {
  const { isLocked, lock } = useLocks();
  lock('a');

  const both = lock('a', 'b');

  expect(both).toBeNull();
  expect(isLocked('b')).toBe(false);
});

it('with one let go should keep what others have taken', () => {
  const { isLocked, lock } = useLocks();
  const letGo = lock('a');
  lock('b');

  letGo?.();

  expect([isLocked('a'), isLocked('b')]).toEqual([false, true]);
});
