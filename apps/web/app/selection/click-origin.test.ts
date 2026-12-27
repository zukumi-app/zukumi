import { beforeEach, describe, expect, it } from 'vitest';
import { clickOrigins, type Press } from './click-origin';

const click = { detail: 1 };
let onBoard: Press | null;
let clicks: ReturnType<typeof clickOrigins>;

function pressAt(timeStamp: number, clientX = 100, pointerType = 'mouse'): PointerEvent {
  return { clientX, clientY: 50, timeStamp, pointerType } as PointerEvent;
}

beforeEach(() => {
  onBoard = null;
  clicks = clickOrigins(() => onBoard);
});

describe('clicks on a bar that has just appeared', () => {
  it('with a finger lifted from the board there should not take its click', () => {
    onBoard = pressAt(1000);

    expect(clicks.originOf(click)).toBe('late');
  });

  it.each([
    ['mouse', 103],
    ['pen', 106],
    ['touch', 120],
  ])('with the second click of a pair by %s should leave it to the board', (pointerType, x) => {
    onBoard = pressAt(1000);

    clicks.press(pressAt(1300, x, pointerType));

    expect(clicks.originOf(click)).toBe('second');
  });

  it('with a slow second click that the browser counts should leave it to the board', () => {
    onBoard = pressAt(1000);

    clicks.press(pressAt(1900));

    expect(clicks.originOf({ detail: 2 })).toBe('second');
  });

  it('with a third click at the same place should not take that one either', () => {
    onBoard = pressAt(1000);
    clicks.press(pressAt(1300));

    clicks.press(pressAt(1600));

    expect(clicks.originOf({ detail: 3 })).toBe('second');
  });

  it('with the bar used before should still not take a click from the board', () => {
    clicks.press(pressAt(500));
    onBoard = pressAt(1000);

    expect(clicks.originOf(click)).toBe('late');
  });
});

describe('clicks on a bar that somebody aims at', () => {
  it.each([
    ['later', pressAt(1500)],
    ['elsewhere', pressAt(1200, 140)],
  ])('with a press %s should take the click', (_case, press) => {
    onBoard = pressAt(1000);

    clicks.press(press);

    expect(clicks.originOf(click)).toBe('own');
  });

  it('with a key pressed since the double click should take the click', () => {
    onBoard = pressAt(1000);
    clicks.press(pressAt(1200));
    onBoard = null;

    clicks.press(pressAt(1400));

    expect(clicks.originOf(click)).toBe('own');
  });

  it('with two quick clicks on the bar should take both', () => {
    onBoard = pressAt(100);
    clicks.press(pressAt(1000));
    const first = clicks.originOf(click);
    clicks.press(pressAt(1200));

    expect([first, clicks.originOf({ detail: 2 })]).toEqual(['own', 'own']);
  });

  it('with the keyboard should take the click', () => {
    onBoard = pressAt(1000);

    expect(clicks.originOf({ detail: 0 })).toBe('own');
  });
});
