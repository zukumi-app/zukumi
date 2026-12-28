import { beforeEach, expect, it, vi } from 'vitest';
import { inTurns, Turns } from './turns.ts';

let now: number;

beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  return () => {
    vi.restoreAllMocks();
  };
});

/** Every step takes four milliseconds. */
function* work(steps: number, seen: string[]): Generator<undefined, string> {
  for (let step = 1; step <= steps; step += 1) {
    now += 4;
    seen.push(`step ${String(step)}`);
    yield;
  }
  return 'result';
}

/** Something else that wants to happen on the page. */
function wait(seen: string[]): void {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    seen.push('page');
    port1.close();
  };
  port2.postMessage(null);
}

it('Q-05: with work that takes long should let the page go on after each turn', async () => {
  const seen: string[] = [];
  const pass = vi.spyOn(Turns.prototype, 'pass');
  wait(seen);

  const result = await inTurns(work(10, seen));

  expect(result).toBe('result');
  expect(pass).toHaveBeenCalledTimes(3);
  expect(seen.filter((what) => what !== 'page')).toHaveLength(10);
  expect(seen.indexOf('page')).toBeGreaterThan(seen.indexOf('step 3'));
  expect(seen.indexOf('page')).toBeLessThan(seen.indexOf('step 10'));
});

it('with little work should do it in one go', async () => {
  const seen: string[] = [];
  wait(seen);

  await inTurns(work(2, seen));

  expect(seen).toEqual(['step 1', 'step 2']);
});
