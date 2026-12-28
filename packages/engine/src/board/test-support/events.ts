import type { PressEvent, PressType, WheelTurn } from '../pointer-events.ts';

const noKeys = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };

const pointer = {
  ...{ ...noKeys, pressure: 0, pointerId: 1, pointerType: 'mouse', button: 0 },
  ...{ clientX: 0, clientY: 0 },
};

/** An event as browsers send it, except for what a test says. */
export function pressEvent(type: PressType, given: Partial<PointerEvent> = {}): PressEvent {
  const { timeStamp, ...more } = given;
  const event = Object.assign(new Event(type, { cancelable: true }), pointer, more);
  if (timeStamp !== undefined) Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  return event;
}

export function wheelEvent(given: Partial<WheelEvent> = {}): Event & WheelTurn {
  const still = { ...noKeys, deltaX: 0, deltaY: 0, deltaMode: 0, clientX: 0, clientY: 0 };
  return Object.assign(new Event('wheel', { cancelable: true }), still, given);
}
