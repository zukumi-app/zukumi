import { beforeEach, expect, it } from 'vitest';
import { RateLimiter } from './rate-limiter.ts';

let time: number;
let limiter: RateLimiter;

beforeEach(() => {
  time = 0;
  limiter = new RateLimiter(2, { now: () => new Date(time) });
});

function use(key: string, times: number): void {
  for (let count = 0; count < times; count += 1) limiter.take(key);
}

it('with requests up to the limit should let them through', () => {
  use('a', 1);

  expect(limiter.take('a')).toBe(true);
});

it('with one request too many should refuse it', () => {
  use('a', 2);

  expect(limiter.take('a')).toBe(false);
});

it('with another key should count on its own', () => {
  use('a', 3);

  expect(limiter.take('b')).toBe(true);
});

it('with the next minute should start again', () => {
  use('a', 3);
  time = 60_000;

  expect(limiter.take('a')).toBe(true);
});

it('with a used up key should tell without counting', () => {
  use('a', 2);

  expect(limiter.isExhausted('a')).toBe(true);
});
