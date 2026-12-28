import { beforeEach, describe, expect, it, vi } from 'vitest';
import { quietPencil, testMeasure } from '../test-support.ts';
import { Graphics } from './graphics.ts';
import type { Picture } from './painter.ts';
import { createPalette } from './palette.ts';
import type { Stage } from './stage.ts';
import { createTestContext } from './test-support.ts';
import type { CardCanvas, GraphicsCard } from './webgl-card.ts';

class TestCanvas extends EventTarget {
  isRemoved = false;
  readonly getContext: CardCanvas['getContext'];

  constructor(getContext: CardCanvas['getContext']) {
    super();
    this.getContext = getContext;
  }

  remove(): void {
    this.isRemoved = true;
  }
}

const quiet = (): void => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

/** Canvases that get a graphics context as long as the browser has one to offer. */
function setUp({ hasCard = true, hasText = true } = {}) {
  const canvases: TestCanvas[] = [];
  const contexts: ReturnType<typeof createTestContext>[] = [];
  const context = (): GraphicsCard => {
    const created = createTestContext();
    contexts.push(created);
    return created.gl;
  };
  const addCanvas = (): TestCanvas => {
    const canvas = new TestCanvas(() => (hasCard ? context() : null));
    canvases.push(canvas);
    return canvas;
  };
  addCanvas();
  const loadMedia = vi.fn(() => Promise.reject(new Error('not found')));
  const picture = { width: 1, height: 1, close: quiet };
  const canvas = { width: 0, height: 0, getContext: () => (hasText ? quietPencil : null) };
  const stage: Stage = {
    ...{ letters: { canvas, picture }, window: null, addCanvas, remove: quiet },
    ...{ drawEmoji: () => picture, shrink: () => picture },
  };
  const onChange = vi.fn<(...given: unknown[]) => void>();
  const graphics = new Graphics(stage, loadMedia, onChange);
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
  return { graphics, canvases, contexts, loadMedia, onChange, shown, lose };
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

describe('leaving and measuring anew', () => {
  it('with the context back after the board was left should not start again', () => {
    const { graphics, contexts, onChange, shown, lose } = setUp();
    lose();
    graphics.destroy();
    const before = contexts.length;
    onChange.mockClear();

    shown().dispatchEvent(new Event('webglcontextrestored'));

    expect(contexts).toHaveLength(before);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('OBJ-07: with texts measured anew should still know the pictures on the graphics card', async () => {
    const { graphics, loadMedia } = setUp();
    graphics.setMeasure(testMeasure);
    graphics.paint(photo);
    await vi.advanceTimersByTimeAsync(0);

    graphics.setMeasure(testMeasure);
    graphics.paint(photo);

    expect(loadMedia).toHaveBeenCalledTimes(1);
  });
});

/** A board with one picture. */
const photo: Picture = {
  view: { scale: 1, origin: { x: 0, y: 0 }, width: 800, height: 600, pixelRatio: 1 },
  palette: createPalette('light'),
  layers: [
    {
      key: 'board',
      revision: 1,
      marks: [],
      groups: [
        {
          object: 'a',
          matrix: [1, 0, 0, 1, 50, 50],
          bounds: { x: 50, y: 50, width: 200, height: 200 },
          opacity: 1,
          items: [
            {
              type: 'image',
              media: 'photo',
              crop: { x: 0, y: 0, width: 1, height: 1 },
              width: 100,
              height: 100,
            },
          ],
        },
      ],
      offset: { x: 0, y: 0 },
      lift: 0,
    },
  ],
  paper: 'flat',
  sharpen: true,
  textBudget: 5,
};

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
