import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadInSpareTime } from './spare-time';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestIdleCallback', undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('Q-08: with parts to load ahead should begin only after the page has had its turn', () => {
  const load = vi.fn(() => Promise.resolve());

  loadInSpareTime([load]);

  expect(load).not.toHaveBeenCalled();
});

it('Q-08: with several parts should load one after the other', async () => {
  const first = vi.fn(() => Promise.withResolvers<never>().promise);
  const second = vi.fn(() => Promise.resolve());
  loadInSpareTime([first, second]);

  await vi.runAllTimersAsync();

  expect(first).toHaveBeenCalledOnce();
  expect(second).not.toHaveBeenCalled();
});

it('Q-08: with one part missing should still load the others', async () => {
  const missing = vi.fn(() => Promise.reject(new Error('offline')));
  const second = vi.fn(() => Promise.resolve());
  loadInSpareTime([missing, second]);

  await vi.runAllTimersAsync();

  expect(second).toHaveBeenCalledOnce();
});

it('Q-08: with the page left should load nothing more', async () => {
  const load = vi.fn(() => Promise.resolve());
  const stop = loadInSpareTime([load]);

  stop();
  await vi.runAllTimersAsync();

  expect(load).not.toHaveBeenCalled();
});
