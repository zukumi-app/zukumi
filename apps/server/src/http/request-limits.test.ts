import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RequestLimits } from './request-limits.ts';

let limits: RequestLimits;

beforeEach(() => {
  vi.useFakeTimers();
  limits = new RequestLimits({ now: () => new Date() }, 300);
  limits.onApplicationBootstrap();
});

afterEach(() => {
  limits.onApplicationShutdown();
  vi.useRealTimers();
});

it('with an address that never comes back should forget it within ten minutes', () => {
  limits.signInsPerAddress.take('198.51.100.1');
  limits.failedSignInsPerAddress.take('198.51.100.1');

  vi.advanceTimersByTime(10 * 60_000);

  expect(limits.signInsPerAddress.size).toBe(0);
  expect(limits.failedSignInsPerAddress.size).toBe(0);
});

it('with a minute that is still running should remember the address', () => {
  vi.advanceTimersByTime(30_000);
  limits.signInsPerAddress.take('198.51.100.1');

  vi.advanceTimersByTime(30_000);

  expect(limits.signInsPerAddress.size).toBe(1);
});
