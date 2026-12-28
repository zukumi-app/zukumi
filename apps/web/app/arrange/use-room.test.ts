import type { EngineState } from '@zukumi/engine';
import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { FakeEngine } from '../board/test-support';
import { useRoom } from './use-room';

const session = {
  least: -120,
  most: 500,
  held: 2,
  widen: vi.fn(),
  finish: vi.fn(),
  cancel: vi.fn(),
};
let engine: FakeEngine;
let gesture: ReturnType<typeof shallowRef<EngineState['gesture']>>;
let room: ReturnType<typeof useRoom>;

beforeEach(() => {
  vi.resetAllMocks();
  engine = new FakeEngine({ onIntent: vi.fn<() => void>(), onState: vi.fn<() => void>() });
  engine.makeRoom.mockReturnValue(session);
  gesture = shallowRef<EngineState['gesture']>('none');
  const desk = { engine };
  room = useRoom({ desk: () => desk, gesture: () => gesture.value ?? 'none' });
});

it('ZFL-14: with room wanted should show some to the right at once and save nothing', () => {
  room.start();

  expect(engine.makeRoom).toHaveBeenCalledExactlyOnceWith('x');
  expect(session.widen).toHaveBeenLastCalledWith(240);
  expect(room.chosen.value).toMatchObject({ axis: 'x', distance: 240, held: 2 });
  expect(session.finish).not.toHaveBeenCalled();
});

it.each([
  [-900, -120],
  [900, 500],
])('ZFL-14 AK2: with %i wanted should go as far as possible', (wanted, possible) => {
  room.start();

  room.widen(wanted);

  expect(session.widen).toHaveBeenLastCalledWith(possible);
  expect(room.chosen.value?.distance).toBe(possible);
});

it('ZFL-14: with the other direction chosen should begin anew that way', () => {
  room.start();

  room.turn('y');

  expect(engine.makeRoom).toHaveBeenLastCalledWith('y');
  expect(room.chosen.value?.axis).toBe('y');
});

it('ZFL-14 AK4: with the room confirmed should save it once and return to the board', () => {
  room.start();

  room.confirm();
  room.confirm();

  expect(session.finish).toHaveBeenCalledOnce();
  expect(room.chosen.value).toBeNull();
  expect(engine.focus).toHaveBeenCalled();
});

it('ZFL-14: with the room given up should save nothing', () => {
  room.start();

  room.cancel();

  expect(session.cancel).toHaveBeenCalledOnce();
  expect(session.finish).not.toHaveBeenCalled();
});

it('ZFL-14: with another gesture on the board should close the bar', async () => {
  room.start();
  gesture.value = 'room';
  await nextTick();

  gesture.value = 'none';
  await nextTick();

  expect(room.chosen.value).toBeNull();
});

it('ZFL-14: with the code still loading should open the bar as soon as it is there', () => {
  engine.makeRoom.mockReturnValueOnce(null);
  room.start();
  const [[open] = []] = engine.afterLoading.mock.calls;
  expect(room.chosen.value).toBeNull();

  open?.();

  expect(room.chosen.value).toMatchObject({ axis: 'x', distance: 240 });
});
