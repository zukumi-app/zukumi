import { expect, it } from 'vitest';
import { SlidePress, swipeOf } from './swipe';

it.each([
  ['a swipe to the left', { x: -80, y: 10 }, 1],
  ['a swipe to the right', { x: 80, y: -10 }, -1],
  ['a tap', { x: 3, y: 2 }, 1],
  ['a short way', { x: -30, y: 0 }, null],
  ['a slanted way', { x: -80, y: 60 }, null],
  ['a way down', { x: 0, y: 90 }, null],
] as const)('WRK-11 AK5: with %s should turn the page as expected', (_case, to, expected) => {
  expect(swipeOf({ x: 0, y: 0 }, to)).toBe(expected);
});

const at = { pointerId: 1, clientX: 100, clientY: 100 };
const left = { ...at, isPrimary: true, button: 0 };

it.each([
  ['the left button', left, at, 1],
  ['the right button', { ...left, button: 2 }, at, null],
  ['the middle button', { ...left, button: 1 }, at, null],
  ['a second finger', { ...left, isPrimary: false }, at, null],
  ['another pointer let go', left, { ...at, pointerId: 2 }, null],
] as const)(
  'WRK-11 AK5: with %s should turn the page only for the first one',
  (_case, pressed, released, expected) => {
    const press = new SlidePress();

    press.begin(pressed);

    expect(press.end(released)).toBe(expected);
  },
);

it('WRK-11 AK5: with a press broken off should not turn the page', () => {
  const press = new SlidePress();
  press.begin(left);

  press.cancel();

  expect(press.end(at)).toBeNull();
});
