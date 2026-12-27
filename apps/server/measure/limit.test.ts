import { expect, it } from 'vitest';
import { limitOf, type Busy } from './limit.ts';

const calm: Busy = {
  instanceCpu: 40,
  instanceThrottled: 0,
  databaseCpu: 30,
  lockWait: 2,
  lockHeld: 8,
  saving: 15,
  distribution: 10,
  network: 1,
  observerDelay: 3,
};

it.each([
  ['nothing busy', {}, 'unclear'],
  ['an instance at the end of its core', { instanceCpu: 92 }, 'processor'],
  ['an instance that is slowed down', { instanceThrottled: 12 }, 'processor'],
  ['many waiting for the lock', { lockWait: 40, saving: 70 }, 'lock'],
  ['a slow database', { lockHeld: 60, saving: 80, lockWait: 10 }, 'database'],
  ['a long way', { network: 25 }, 'network'],
  ['a busy observer and a busy instance', { observerDelay: 30, instanceCpu: 95 }, 'observer'],
])('with %s should name the limit', (_case, change, limit) => {
  expect(limitOf({ ...calm, ...change })).toBe(limit);
});
