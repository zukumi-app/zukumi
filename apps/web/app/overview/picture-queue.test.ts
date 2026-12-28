import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { createPictureQueue } from './picture-queue';

const minute = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

interface Waiting {
  readonly queue: ReturnType<typeof createPictureQueue>;
  readonly load: Mock<(index: number) => void>;
  /** Takes the picture with this index out of the queue. */
  readonly leave: readonly (() => void)[];
}

function addMany(count: number): Waiting {
  const queue = createPictureQueue();
  const load = vi.fn<(index: number) => void>();
  const leave = Array.from({ length: count }, (_, index) =>
    queue.add(() => {
      load(index);
    }),
  );
  return { queue, load, leave };
}

it('BRD-01 AK5: with a page of tiles in view should load all of them at once', () => {
  expect(addMany(40).load).toHaveBeenCalledTimes(40);
});

it('BRD-01 AK5: with 1,500 tiles scrolled past should ask for at most 160 pictures in a minute', () => {
  const { load } = addMany(1_500);

  vi.advanceTimersByTime(minute);

  expect(load).toHaveBeenCalledTimes(160);
});

it('BRD-01 AK5: with more tiles waiting should load them in their order', () => {
  const { load } = addMany(42);

  vi.advanceTimersByTime(1_000);

  expect(load.mock.calls.slice(40)).toEqual([[40], [41]]);
});

it('BRD-01 AK5: with a tile out of sight before its turn should not ask for its picture', () => {
  const { load, leave } = addMany(42);

  leave[40]?.();
  vi.advanceTimersByTime(minute);

  expect(load).toHaveBeenCalledTimes(41);
  expect(load).not.toHaveBeenCalledWith(40);
});

it('BRD-01 AK5: with a rest after many tiles should again load a page of them at once', () => {
  const { queue, load } = addMany(40);
  vi.advanceTimersByTime(minute);

  for (let index = 0; index < 41; index += 1)
    queue.add(() => {
      load(index);
    });

  expect(load).toHaveBeenCalledTimes(80);
  expect(vi.getTimerCount()).toBe(1);
});

it('with nothing left to do should stop its clock', () => {
  addMany(3);

  vi.advanceTimersByTime(minute);

  expect(vi.getTimerCount()).toBe(0);
});
