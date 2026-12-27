import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Graphics } from './graphics.ts';
import { createTestContext } from './test-support.ts';

interface TestCanvas extends EventTarget {
  readonly isRemoved: boolean;
}

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

/** Canvases that get a graphics context as long as the browser has one to offer. */
function setUp({ hasCard = true, hasText = true } = {}) {
  const canvases: TestCanvas[] = [];
  const createElement = (tag: string): object => {
    const element = Object.assign(new EventTarget(), {
      width: 0,
      height: 0,
      style: {},
      isRemoved: false,
      ownerDocument: { createElement: (name: string) => createElement(name) },
      setAttribute: () => undefined,
      append: () => undefined,
      getContext: (type: string) =>
        (type === '2d' ? hasText : hasCard) ? createTestContext().gl : null,
      remove() {
        this.isRemoved = true;
      },
    });
    if (tag === 'canvas') canvases.push(element);
    return element;
  };
  const root = { ownerDocument: { createElement, defaultView: null }, append: () => undefined };
  const onChange = vi.fn();
  const graphics = new Graphics(
    root as unknown as HTMLElement,
    () => Promise.reject(new Error('not found')),
    onChange,
  );
  onChange.mockClear();
  // The first canvas is the one that texts are drawn on.
  const shown = (): TestCanvas => {
    const last = canvases.at(-1);
    if (last === undefined) throw new Error('There is no canvas.');
    return last;
  };
  const lose = (): Event => {
    const event = new Event('webglcontextlost', { cancelable: true });
    shown().dispatchEvent(event);
    return event;
  };
  return { graphics, canvases, onChange, shown, lose };
}

describe('losing the graphics card', () => {
  it('with the context lost should say so and ask the browser for a new one', () => {
    const { graphics, onChange, lose } = setUp();

    const event = lose();

    expect(graphics.status).toBe('restoring');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('with the context back in time should go on with the same canvas', () => {
    const { graphics, canvases, shown, lose } = setUp();
    lose();
    vi.advanceTimersByTime(499);

    shown().dispatchEvent(new Event('webglcontextrestored'));
    vi.advanceTimersByTime(1000);

    expect(graphics.status).toBe('ok');
    expect(canvases).toHaveLength(2);
  });

  it('with no context for half a second should replace the canvas', () => {
    const { graphics, canvases, lose } = setUp();
    lose();

    vi.advanceTimersByTime(500);

    expect(graphics.status).toBe('ok');
    expect(canvases.map(({ isRemoved }) => isRemoved)).toEqual([false, true, false]);
  });

  it('with news from a canvas that has been replaced should not react any more', () => {
    const { graphics, canvases, lose } = setUp();
    lose();
    vi.advanceTimersByTime(500);

    canvases[1]?.dispatchEvent(new Event('webglcontextlost'));

    expect(graphics.status).toBe('ok');
  });

  it('with the board left meanwhile should not create another canvas', () => {
    const { graphics, canvases, lose } = setUp();
    lose();

    graphics.destroy();
    vi.advanceTimersByTime(1000);

    expect(canvases).toHaveLength(2);
  });
});

describe('the canvas', () => {
  it('with a browser without a graphics card should say that there is none', () => {
    expect(setUp({ hasCard: false }).graphics.status).toBe('unavailable');
  });

  it('with a browser that cannot draw text should say that there is no canvas, also later', () => {
    const { graphics, lose } = setUp({ hasText: false });
    const before = graphics.status;

    lose();
    vi.advanceTimersByTime(500);

    expect([before, graphics.status, graphics.hasText]).toEqual([
      'unavailable',
      'unavailable',
      false,
    ]);
  });

  it('with a new size should report that the canvas is empty, with the same size not', () => {
    const { graphics } = setUp();

    expect([graphics.resize(800, 600), graphics.resize(800, 600)]).toEqual([true, false]);
  });
});
