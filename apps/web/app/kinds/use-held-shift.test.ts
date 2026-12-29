import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountSetup } from '../board/test-support';
import { useHeldShift } from './use-held-shift';

let page: EventTarget;

beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function send(type: string, shiftKey: boolean): void {
  page.dispatchEvent(Object.assign(new Event(type), { shiftKey }));
}

it('OBJ-08 AK4: with Shift pressed and released should say so each time', () => {
  const { result: isHeld } = mountSetup(useHeldShift);

  send('keydown', true);
  const whilePressed = isHeld.value;
  send('keyup', false);

  expect([whilePressed, isHeld.value]).toEqual([true, false]);
});

it('OBJ-08 AK4: with Shift pressed before should know it from the pointer', () => {
  const { result: isHeld } = mountSetup(useHeldShift);

  send('pointermove', true);

  expect(isHeld.value).toBe(true);
});

it('OBJ-08 AK4: with another window in front should no longer take Shift for pressed', () => {
  const { result: isHeld } = mountSetup(useHeldShift);
  send('keydown', true);

  page.dispatchEvent(new Event('blur'));

  expect(isHeld.value).toBe(false);
});

it('OBJ-08 AK4: with the button gone should no longer listen', () => {
  const { result: isHeld, unmount } = mountSetup(useHeldShift);

  unmount();
  send('keydown', true);

  expect(isHeld.value).toBe(false);
});
