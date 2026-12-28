import { beforeEach, expect, it, vi } from 'vitest';
import { HeldKey } from './held-key';

const hold = vi.fn<() => void>();
let key: HeldKey;

beforeEach(() => {
  hold.mockReset();
  key = new HeldKey(hold);
});

it('ZFL-14: with the key down should count until it is let go, however often it repeats', () => {
  key.press('KeyR');
  key.press('KeyR');
  key.release('KeyR');

  expect(hold.mock.calls).toEqual([[true], [false]]);
});

it('with another key let go should still count', () => {
  key.press('KeyR');

  key.release('KeyT');

  expect(hold.mock.calls).toEqual([[true]]);
});

it('with the window left should no longer count', () => {
  key.press('KeyR');

  key.cancel();
  key.release('KeyR');

  expect(hold.mock.calls).toEqual([[true], [false]]);
});

it('with the window left and no key down should have nothing to let go', () => {
  key.cancel();

  expect(hold).not.toHaveBeenCalled();
});
