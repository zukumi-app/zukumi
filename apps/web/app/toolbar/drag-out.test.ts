import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DragOut } from './drag-out';

let page: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  page = new EventTarget();
});

afterEach(() => {
  vi.useRealTimers();
});

function pointer(clientX: number, clientY = 0, button = 0): PointerEvent {
  const target = {
    ownerDocument: page,
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  };
  // Only these properties matter here.
  return { button, clientX, clientY, pointerId: 1, target } as unknown as PointerEvent;
}

it('ZFL-10 AK1: with a press moved far enough should take the object out once', () => {
  const begin = vi.fn();
  const dragOut = new DragOut<string>(begin);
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
  const begin = vi.fn();
  const dragOut = new DragOut<string>(begin);
  const { onPointerdown, onPointermove, onPointerup } = dragOut.listenersFor('star');

  onPointerdown(pointer(0));
  onPointerup();
  onPointermove(pointer(20));

  expect(begin).not.toHaveBeenCalled();
  expect(dragOut.hasDragged).toBe(false);
});

it('with another button than the main one should not drag', () => {
  const begin = vi.fn();
  const { onPointerdown, onPointermove } = new DragOut<string>(begin).listenersFor('star');

  onPointerdown(pointer(0, 0, 2));
  onPointermove(pointer(20));

  expect(begin).not.toHaveBeenCalled();
});

it('with a click after a drag should tell both apart', () => {
  const dragOut = new DragOut<string>(vi.fn());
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
    const dragOut = new DragOut<string>(vi.fn());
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
