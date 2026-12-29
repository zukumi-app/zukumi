import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keepPageSize } from './page-size';

/** As much of an element as the gestures ask for. */
class FakeElement extends EventTarget {
  readonly #parent: FakeElement | null;
  readonly #matches: string;

  constructor(parent: FakeElement | null, matches = '') {
    super();
    this.#parent = parent;
    this.#matches = matches;
  }

  contains(other: unknown): boolean {
    if (!(other instanceof FakeElement)) return false;
    return other === this || this.contains(other.#parent);
  }

  closest(selector: string): FakeElement | null {
    if (selector.split(', ').includes(this.#matches)) return this;
    return this.#parent?.closest(selector) ?? null;
  }
}

/** Called with "new" by the code under test. */
function FakeWheel(type: string, { ctrlKey = false, deltaY = 0 }: Partial<WheelEvent>): Event {
  return Object.assign(new Event(type, { cancelable: true }), { ctrlKey, deltaY });
}

const board = new FakeElement(null, '.board-page');
const bar = new FakeElement(board);
const panel = new FakeElement(new FakeElement(board, '[data-area="panel"]'));
const dialog = new FakeElement(null, '[role="dialog"]');
let canvas: FakeElement;
let page: EventTarget;
let zoomed: ReturnType<typeof vi.fn<(event: Event) => void>>;
let stop: (() => void) | null = null;

function begin({ scale = 1, maxTouchPoints = 0 } = {}): void {
  vi.stubGlobal('visualViewport', { scale });
  vi.stubGlobal('navigator', { maxTouchPoints });
  stop = keepPageSize(canvas);
}

/** Returns whether the browser is left to do what it does by itself. */
function send(event: Event, target: FakeElement): boolean {
  Object.defineProperty(event, 'target', { value: target });
  return page.dispatchEvent(event);
}

const pinch = (deltaY: number) => FakeWheel('wheel', { ctrlKey: true, deltaY });

beforeEach(() => {
  canvas = new FakeElement(board);
  page = new EventTarget();
  zoomed = vi.fn();
  for (const type of ['wheel', 'gesturechange']) canvas.addEventListener(type, zoomed);
  vi.stubGlobal('document', page);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('WheelEvent', FakeWheel);
});

afterEach(() => {
  stop?.();
  vi.unstubAllGlobals();
});

it('ZFL-01: with two fingers over a bar should zoom the board instead of the page', () => {
  begin();

  expect(send(pinch(-10), bar)).toBe(false);

  expect(zoomed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ ctrlKey: true, deltaY: -10 }),
  );
});

it.each([
  ['a panel', panel],
  ['a window', dialog],
])('ZFL-01: with two fingers over %s should change nothing', (_name, target) => {
  begin();

  expect(send(pinch(-10), target)).toBe(false);

  expect(zoomed).not.toHaveBeenCalled();
});

it('with an ordinary turn of the wheel should let a panel scroll', () => {
  begin();

  expect(send(FakeWheel('wheel', { deltaY: 10 }), panel)).toBe(true);
});

it('with two fingers over the canvas should leave them to the board', () => {
  begin();

  expect(send(pinch(-10), canvas)).toBe(true);

  expect(zoomed).not.toHaveBeenCalled();
});

it('ZFL-01: with the page enlarged should let the browser make it smaller, also over the canvas', () => {
  begin({ scale: 2 });
  const heard = vi.fn();
  page.addEventListener('wheel', () => {
    heard();
  });

  expect(send(pinch(10), canvas)).toBe(true);
  expect(send(pinch(10), bar)).toBe(true);
  expect(heard).not.toHaveBeenCalled();
  expect(send(pinch(-10), bar)).toBe(false);
});

it('ZFL-01: with the gesture of Safari over a bar should zoom the board', () => {
  begin();
  const gesture = Object.assign(new Event('gesturechange', { cancelable: true }), {
    scale: 1.2,
    clientX: 5,
    clientY: 7,
  });

  expect(send(gesture, bar)).toBe(false);

  expect(zoomed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ scale: 1.2, clientX: 5, clientY: 7 }),
  );
});

it('with a touch screen should leave the gesture of Safari to the browser', () => {
  begin({ maxTouchPoints: 5 });

  expect(send(new Event('gesturechange', { cancelable: true }), bar)).toBe(true);
});
