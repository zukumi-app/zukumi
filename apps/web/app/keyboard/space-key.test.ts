import { beforeEach, expect, it, vi } from 'vitest';
import { SpaceKey } from './space-key';

const hold = vi.fn<() => void>();
const tap = vi.fn<() => void>();
const writeSpace = vi.fn<() => void>();
let space: SpaceKey;

beforeEach(() => {
  hold.mockReset();
  tap.mockReset();
  writeSpace.mockReset();
  space = new SpaceKey({ hold, tap, write: writeSpace });
});

it('BAR-01 AK5: with a short press should select the focused object', () => {
  space.press(0, false);
  space.release(100, false, false);

  expect(tap).toHaveBeenCalledExactlyOnceWith(false);
  expect(hold.mock.calls).toEqual([[true], [false]]);
});

it('with a long press or a drag should only have been the hand', () => {
  space.press(0, false);
  space.release(300, false, false);
  space.press(1000, false);
  space.release(1100, false, true);

  expect(tap).not.toHaveBeenCalled();
});

it('with the key repeating should hold the hand once', () => {
  space.press(0, false);
  space.press(30, false);

  expect(hold).toHaveBeenCalledTimes(1);
});

it('with the window losing the focus should let go of the hand', () => {
  space.press(0, false);

  space.cancel();
  space.release(50, false, false);

  expect(hold).toHaveBeenLastCalledWith(false);
  expect(tap).not.toHaveBeenCalled();
});

it('UX 5.3: with a field ready should write a space when tapped, and select nothing', () => {
  space.press(0, true);
  space.release(100, false, false);

  expect(writeSpace).toHaveBeenCalledOnce();
  expect(tap).not.toHaveBeenCalled();
  expect(hold).toHaveBeenLastCalledWith(false);
});

it.each([
  ['held', 300, false],
  ['used to drag', 100, true],
])('UX 5.3: with a field ready and the key %s should only be the hand', (_, until, hasDragged) => {
  space.press(0, true);
  space.release(until, false, hasDragged);

  expect(writeSpace).not.toHaveBeenCalled();
  expect(tap).not.toHaveBeenCalled();
});

it('UX 5.3: with the next key pressed before the release should write the space first, and once', () => {
  space.press(0, true);

  space.yieldTo('Shift', 30, false);
  expect(writeSpace).not.toHaveBeenCalled();
  space.yieldTo('N', 40, false);
  space.release(60, false, false);

  expect(writeSpace).toHaveBeenCalledOnce();
  expect(hold.mock.calls).toEqual([[true], [false]]);
});

it('with no field ready should leave the key to the hand when another one follows', () => {
  space.press(0, false);

  space.yieldTo('n', 40, false);

  expect(writeSpace).not.toHaveBeenCalled();
  expect(hold).toHaveBeenCalledExactlyOnceWith(true);
});

it('UX 5.3: with the key held for longer should stay the hand when another one follows', () => {
  space.press(0, true);

  space.yieldTo('n', 300, false);

  expect(writeSpace).not.toHaveBeenCalled();
  expect(hold).toHaveBeenCalledExactlyOnceWith(true);
});

it('with the window losing the focus and no key down should have nothing to let go', () => {
  space.cancel();

  expect(hold).not.toHaveBeenCalled();
});
