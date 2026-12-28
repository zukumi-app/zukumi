import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ExtendedRoom } from '../live/room-extension.ts';
import { ReactionRoom } from './reaction-room.ts';

const broadcast = vi.fn<ExtendedRoom['broadcast']>();
let room: ReactionRoom;

beforeEach(() => {
  vi.useFakeTimers();
  broadcast.mockClear();
  room = new ReactionRoom({
    board: 'board',
    connections: new Set(),
    everyone: () => [],
    broadcast,
    publish: vi.fn<() => void>(),
    setQuiet: vi.fn<() => void>(),
    isQuiet: () => false,
    changeHand: vi.fn<() => void>(),
  });
});

afterEach(() => {
  room.close();
  vi.useRealTimers();
});

it('NOT-08 AK2: with a first reaction should tell everybody at once', () => {
  room.hint({ type: 'reactions' });

  expect(broadcast.mock.calls).toEqual([[{ type: 'changed', area: 'reactions' }]]);
});

it('with many reactions at once should tell everybody twice, the second time after all of them', () => {
  for (let count = 0; count < 30; count += 1) room.hint({ type: 'reactions' });
  const atOnce = broadcast.mock.calls.length;

  vi.advanceTimersByTime(5_000);

  expect(atOnce).toBe(1);
  expect(broadcast).toHaveBeenCalledTimes(2);
});

it('with nobody left should tell nothing more', () => {
  room.hint({ type: 'reactions' });
  room.hint({ type: 'reactions' });

  room.close();

  vi.advanceTimersByTime(5_000);
  expect(broadcast).toHaveBeenCalledTimes(1);
});

it('with another hint should say nothing', () => {
  room.hint({ type: 'access' });

  expect(broadcast).not.toHaveBeenCalled();
});
