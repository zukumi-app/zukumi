import { beforeEach, expect, it, vi } from 'vitest';
import { announce, announcement, ChangeBundle } from './announcer';

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

it('BAR-05 AK2: with many changes of others should say one number every ten seconds', () => {
  const say = vi.fn<() => void>();
  const bundle = new ChangeBundle(say);
  bundle.add(1);
  vi.advanceTimersByTime(5000);
  bundle.add(3);
  vi.advanceTimersByTime(5000);
  expect(say).toHaveBeenCalledExactlyOnceWith(4);

  bundle.add(2);
  vi.advanceTimersByTime(9999);
  expect(say).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);

  expect(say).toHaveBeenLastCalledWith(2);
});

it('with the board closed should say nothing more', () => {
  const say = vi.fn<() => void>();
  const bundle = new ChangeBundle(say);
  bundle.add(1);

  bundle.stop();
  vi.advanceTimersByTime(20_000);

  expect(say).not.toHaveBeenCalled();
});

it('BAR-05 AK1: with the same text twice should change the live region both times', () => {
  announce('Note added');
  const first = announcement.value;

  announce('Note added');

  expect(announcement.value).not.toBe(first);
  expect(announcement.value).toContain('Note added');
});
