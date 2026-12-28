import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Deadlines, type DueTask } from './deadlines.ts';

const interval = 250;
const now = new Date('2026-12-23T10:00:00.000Z');
let deadlines: Deadlines;

beforeEach(() => {
  vi.useFakeTimers();
  Logger.overrideLogger(false);
  deadlines = new Deadlines({ now: () => now });
});

afterEach(async () => {
  await deadlines.onModuleDestroy();
  vi.useRealTimers();
});

/** A task with a number of works that are due from the start. */
function taskWith(...works: (() => Promise<void>)[]) {
  const claim = vi.fn<DueTask['claim']>(() => Promise.resolve(works.shift() ?? null));
  return { name: 'test', claim };
}

it('with nothing due should ask four times a second for the time of the server', async () => {
  const task = taskWith();
  deadlines.add(task);
  deadlines.onApplicationBootstrap();

  await vi.advanceTimersByTimeAsync(1_000);

  expect(task.claim.mock.calls).toEqual([[now], [now], [now], [now]]);
});

it('with several works due at once should start all of them in the same round', async () => {
  const [first, second] = [
    vi.fn(() => Promise.resolve(undefined)),
    vi.fn(() => Promise.resolve(undefined)),
  ];
  deadlines.add(taskWith(first, second));
  deadlines.onApplicationBootstrap();

  await vi.advanceTimersByTimeAsync(interval);

  expect(first).toHaveBeenCalledOnce();
  expect(second).toHaveBeenCalledOnce();
});

it('with one work that takes long should still start the next one', async () => {
  const slow = Promise.withResolvers<undefined>();
  const next = vi.fn(() => Promise.resolve(undefined));
  deadlines.add(taskWith(() => slow.promise, next));
  deadlines.onApplicationBootstrap();

  await vi.advanceTimersByTimeAsync(interval);

  slow.resolve(undefined);
  expect(next).toHaveBeenCalledOnce();
});

it.each([
  ['a work', taskWith(() => Promise.reject(new Error('broken')))],
  ['the database', { name: 'test', claim: vi.fn(() => Promise.reject(new Error('broken'))) }],
])('with %s failing should ask again', async (_case, task) => {
  deadlines.add(task);
  deadlines.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(interval);
  task.claim.mockClear();

  await vi.advanceTimersByTimeAsync(interval);

  expect(task.claim).toHaveBeenCalledOnce();
});

it('with the end of the server during a claim should finish that work and claim no other', async () => {
  const claimed = Promise.withResolvers<() => Promise<void>>();
  const work = vi.fn(() => Promise.resolve(undefined));
  const task = { name: 'test', claim: vi.fn<DueTask['claim']>(() => claimed.promise) };
  deadlines.add(task);
  deadlines.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(interval);

  const ending = deadlines.onModuleDestroy();
  task.claim.mockResolvedValue(null);
  claimed.resolve(work);
  await ending;

  expect(work).toHaveBeenCalledOnce();
  expect(task.claim).toHaveBeenCalledOnce();
});

it('with the end of the server should finish what has begun and claim nothing more', async () => {
  const work = Promise.withResolvers<undefined>();
  const task = taskWith(() => work.promise);
  deadlines.add(task);
  deadlines.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(interval);
  task.claim.mockClear();
  let hasEnded = false;

  const ending = deadlines.onModuleDestroy().then(() => {
    hasEnded = true;
  });

  await vi.advanceTimersByTimeAsync(interval);
  expect(hasEnded).toBe(false);
  work.resolve(undefined);
  await ending;
  expect(task.claim).not.toHaveBeenCalled();
});
