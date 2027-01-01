import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragOut, type DragOutEvent } from './drag-out';

let page: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  page = new EventTarget();
});

afterEach(() => {
  vi.useRealTimers();
});

function pointer(
  clientX: number,
  clientY = 0,
  { button = 0, pointerType = 'mouse' } = {},
): DragOutEvent {
  const target = {
    ownerDocument: page,
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  };
  return { button, clientX, clientY, pointerId: 1, pointerType, target };
}

it('ZFL-10 AK1: with a press moved far enough should take the object out once', () => {
  const begin = vi.fn<(item: string) => void>();
  const dragOut = new DragOut<string, DragOutEvent>(begin);
  const { onPointerdown, onPointermove } = dragOut.listenersFor('star');

  onPointerdown(pointer(0));
  onPointermove(pointer(4));
  onPointermove(pointer(6));
  onPointermove(pointer(20));

  expect(begin).toHaveBeenCalledTimes(1);
  expect(begin.mock.calls[0]?.[0]).toBe('star');
  expect(dragOut.hasDragged).toBe(true);
});

it('with the pointer let go in place should stay a click', () => {
  const begin = vi.fn<(item: string) => void>();
  const dragOut = new DragOut<string, DragOutEvent>(begin);
  const { onPointerdown, onPointermove, onPointerup } = dragOut.listenersFor('star');

  onPointerdown(pointer(0));
  onPointerup();
  onPointermove(pointer(20));

  expect(begin).not.toHaveBeenCalled();
  expect(dragOut.hasDragged).toBe(false);
});

it('with another button than the main one should not drag', () => {
  const begin = vi.fn<(item: string) => void>();
  const { onPointerdown, onPointermove } = new DragOut<string, DragOutEvent>(begin).listenersFor(
    'star',
  );

  onPointerdown(pointer(0, 0, { button: 2 }));
  onPointermove(pointer(20));

  expect(begin).not.toHaveBeenCalled();
});

describe.each(['touch', 'pen'])('with a %s on an item of a list that scrolls', (pointerType) => {
  it.each([
    ['x', 20, 3],
    ['y', 3, 20],
  ] as const)('should leave a movement along %s to the scrolling', (axis, x, y) => {
    const begin = vi.fn<(item: string) => void>();
    const dragOut = new DragOut<string, DragOutEvent>(begin);
    const { onPointerdown, onPointermove } = dragOut.listenersFor('star', axis);

    onPointerdown(pointer(0, 0, { pointerType }));
    onPointermove(pointer(x, y, { pointerType }));
    onPointermove(pointer(y, x, { pointerType }));

    expect(begin).not.toHaveBeenCalled();
    // Only a finger that hardly moves still causes a click, and that one is meant.
    expect(dragOut.hasDragged).toBe(false);
  });

  it.each([
    ['x', 3, -20],
    ['y', 20, 3],
  ] as const)('should take the item out with a movement across %s', (axis, x, y) => {
    const begin = vi.fn<(item: string) => void>();
    const { onPointerdown, onPointermove } = new DragOut<string, DragOutEvent>(begin).listenersFor(
      'star',
      axis,
    );

    onPointerdown(pointer(0, 0, { pointerType }));
    onPointermove(pointer(x, y, { pointerType }));

    expect(begin).toHaveBeenCalledTimes(1);
  });
});

it('with a mouse moved along a list that scrolls should take the item out', () => {
  const begin = vi.fn<(item: string) => void>();
  const { onPointerdown, onPointermove } = new DragOut<string, DragOutEvent>(begin).listenersFor(
    'star',
    'x',
  );

  onPointerdown(pointer(0));
  onPointermove(pointer(20));

  expect(begin).toHaveBeenCalledTimes(1);
});

it('with a click after a drag should tell both apart', () => {
  const dragOut = new DragOut<string, DragOutEvent>(vi.fn<() => void>());
  const { onPointerdown, onPointermove, onPointerup } = dragOut.listenersFor('star');
  onPointerdown(pointer(0));
  onPointermove(pointer(20));

  onPointerdown(pointer(0));
  onPointerup();

  expect(dragOut.hasDragged).toBe(false);
});

it.each(['pointerup', 'pointercancel'])(
  'ZFL-10 AK6: with the %s of a drag on the board should let the next key choose again',
  (end) => {
    const dragOut = new DragOut<string, DragOutEvent>(vi.fn<() => void>());
    const { onPointerdown, onPointermove } = dragOut.listenersFor('star');
    onPointerdown(pointer(0));
    onPointermove(pointer(20));

    page.dispatchEvent(new Event(end));
    // The click of the pointer itself comes at once.
    const atOnce = dragOut.hasDragged;
    vi.runAllTimers();

    expect([atOnce, dragOut.hasDragged]).toEqual([true, false]);
  },
);

it('with many drags ended should no longer listen for their end', () => {
  const dragOut = new DragOut<string, DragOutEvent>(vi.fn<() => void>());
  const { onPointerdown, onPointermove } = dragOut.listenersFor('star');
  Array.from({ length: 100 }).forEach(() => {
    onPointerdown(pointer(0));
    onPointermove(pointer(20));
    page.dispatchEvent(new Event('pointerup'));
  });
  vi.runAllTimers();

  page.dispatchEvent(new Event('pointercancel'));

  expect(vi.getTimerCount()).toBe(0);
});
