import { beforeEach, describe, expect, it, vi } from 'vitest';
import { quietPencil, testMeasure } from '../test-support.ts';
import { Graphics } from './graphics.ts';
import type { Picture } from './painter.ts';
import { createPalette } from './palette.ts';
import type { OpenedCanvas, Stage } from './stage.ts';
import type { Surface } from './surface.ts';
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
function setUp({
  hasCard = true,
  hasText = true,
  isRefusing = false,
  openGpu = () => Promise.resolve(null),
}: Partial<{
  hasCard: boolean;
  hasText: boolean;
  /** The first context refuses the shaders and does not say why. */
  isRefusing: boolean;
  openGpu: Stage['openGpu'];
}> = {}) {
  const canvases: TestCanvas[] = [];
  const contexts: ReturnType<typeof createTestContext>[] = [];
  const context = (): GraphicsCard => {
    const created = createTestContext();
    if (isRefusing && contexts.length === 0)
      Object.assign(created, { isLinked: false, reason: '' });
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
    ...{ letters: { canvas, picture }, window: null, addCanvas, openGpu, remove: quiet },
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

describe('shaders refused without a reason', () => {
  const report = vi.fn<(error: unknown) => void>();

  beforeEach(() => {
    report.mockClear();
    vi.stubGlobal('reportError', report);
    return () => {
      vi.unstubAllGlobals();
    };
  });

  it('with no news of a loss for half a second should say that there is no canvas', () => {
    const { graphics, onChange } = setUp({ isRefusing: true });
    vi.advanceTimersByTime(499);
    const before = graphics.status;

    vi.advanceTimersByTime(1);

    expect([before, graphics.status]).toEqual(['ok', 'unavailable']);
    expect(report).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('with news of a loss should replace the canvas and report nothing', () => {
    const { graphics, canvases, lose } = setUp({ isRefusing: true });
    vi.advanceTimersByTime(100);
    lose();

    vi.advanceTimersByTime(1000);

    expect(graphics.status).toBe('ok');
    expect(canvases).toHaveLength(3);
    expect(report).not.toHaveBeenCalled();
  });

  it('with the board left meanwhile should report nothing', () => {
    const { graphics } = setUp({ isRefusing: true });

    graphics.destroy();
    vi.advanceTimersByTime(1000);

    expect(report).not.toHaveBeenCalled();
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

/** WebGPU that starts when the test says so. */
function setUpWebGpu(options: Parameters<typeof setUp>[0] = {}) {
  const answer = Promise.withResolvers<OpenedCanvas | null>();
  const lost = Promise.withResolvers<undefined>();
  const surface = {
    ...{ resize: vi.fn<Surface['resize']>(), draw: vi.fn<Surface['draw']>() },
    ...{ setRectangles: quiet, dropRectangles: quiet, putText: quiet },
    ...{ putPicture: quiet, dropPicture: quiet, destroy: vi.fn<Surface['destroy']>() },
  } satisfies Surface;
  const remove = vi.fn<() => void>();
  const openGpu = vi.fn<Stage['openGpu']>(() => answer.promise);
  const parts = setUp({ openGpu, ...options });
  parts.graphics.setMeasure(testMeasure);
  parts.graphics.resize(800, 600);
  const settled = () => vi.advanceTimersByTimeAsync(0);
  return {
    ...{ ...parts, surface, remove, openGpu, settled },
    start: async () => {
      parts.graphics.preferWebGpu(true);
      answer.resolve({ surface, lost: lost.promise, canvas: { remove } });
      await settled();
    },
    fail: async () => {
      parts.graphics.preferWebGpu(true);
      answer.resolve(null);
      await settled();
    },
    breakDown: async () => {
      lost.resolve(undefined);
      await settled();
    },
  };
}

describe('PER-10 AK4: starting WebGPU', () => {
  it('with nobody asking for it should not be started', () => {
    const { graphics, openGpu } = setUpWebGpu();

    graphics.preferWebGpu(false);

    expect(openGpu).not.toHaveBeenCalled();
    expect(graphics.webGpu).toBe('off');
  });

  it('with it still starting should go on drawing with WebGL', () => {
    const { graphics, contexts, canvases } = setUpWebGpu();

    graphics.preferWebGpu(true);
    graphics.paint(photo);

    expect([graphics.webGpu, graphics.status, contexts.length]).toEqual(['starting', 'ok', 1]);
    expect(canvases[1]?.isRemoved).toBe(false);
  });

  it('with it ready should show the canvas from before until the first picture is drawn', async () => {
    const { graphics, canvases, surface, start } = setUpWebGpu();
    await start();
    const wasRemoved = canvases[1]?.isRemoved;

    graphics.paint(photo);

    expect([graphics.webGpu, wasRemoved, canvases[1]?.isRemoved]).toEqual(['on', false, true]);
    expect(surface.resize).toHaveBeenCalledWith(800, 600);
    expect(surface.draw).toHaveBeenCalledTimes(1);
  });

  it('with a browser that cannot should keep the canvas and not ask again', async () => {
    const { graphics, canvases, openGpu, onChange, fail } = setUpWebGpu();
    await fail();

    graphics.preferWebGpu(false);
    graphics.preferWebGpu(true);

    expect([graphics.webGpu, graphics.status]).toEqual(['failed', 'ok']);
    expect(canvases[1]?.isRemoved).toBe(false);
    expect(openGpu).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalled();
  });
});

describe('PER-10 AK4: leaving WebGPU', () => {
  it('with it lost should go on with WebGL at once and keep its last picture until then', async () => {
    const { graphics, contexts, surface, remove, start, breakDown } = setUpWebGpu();
    await start();
    graphics.paint(photo);

    await breakDown();
    const removedEarly = remove.mock.calls.length;
    graphics.paint(photo);

    expect([graphics.webGpu, graphics.status, contexts.length]).toEqual(['failed', 'ok', 2]);
    expect([removedEarly, remove.mock.calls.length]).toEqual([0, 1]);
    expect(surface.destroy).toHaveBeenCalledTimes(1);
  });

  it('with neither way left should not keep an old picture', async () => {
    const { graphics, surface, remove, start, breakDown } = setUpWebGpu({ hasCard: false });
    await start();
    graphics.paint(photo);
    const before = graphics.status;

    await breakDown();

    expect([before, graphics.status]).toEqual(['ok', 'unavailable']);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(surface.destroy).toHaveBeenCalledTimes(1);
  });

  it('with it switched off again should return to WebGL', async () => {
    const { graphics, contexts, remove, start } = setUpWebGpu();
    await start();
    graphics.paint(photo);

    graphics.preferWebGpu(false);
    graphics.paint(photo);

    expect([graphics.webGpu, graphics.status, contexts.length]).toEqual(['off', 'ok', 2]);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('PER-10 AK4: WebGPU that nobody waits for', () => {
  it.each([
    [
      'switched off',
      (graphics: Graphics) => {
        graphics.preferWebGpu(false);
      },
    ],
    [
      'left',
      (graphics: Graphics) => {
        graphics.destroy();
      },
    ],
  ])('with the board %s before it is ready should give it back', async (_, leave) => {
    const { graphics, surface, remove, start, settled } = setUpWebGpu();
    const isReady = start();

    leave(graphics);
    await isReady;
    await settled();

    expect(graphics.webGpu).not.toBe('on');
    expect(surface.destroy).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('with the board left before the first picture should remove both canvases', async () => {
    const { graphics, canvases, surface, start } = setUpWebGpu();
    await start();

    graphics.destroy();

    expect(canvases[1]?.isRemoved).toBe(true);
    expect(surface.destroy).toHaveBeenCalledTimes(1);
  });

  it('with a browser that cannot draw text should not be started', () => {
    const { graphics, openGpu } = setUpWebGpu({ hasText: false });

    graphics.preferWebGpu(true);

    expect(openGpu).not.toHaveBeenCalled();
  });
});

describe('PER-10 AK4: WebGPU that refuses a picture', () => {
  const moved: Picture = { ...photo, view: { ...photo.view, origin: { x: 10, y: 0 } } };
  const report = vi.fn<(error: unknown) => void>();

  beforeEach(() => {
    report.mockClear();
    vi.stubGlobal('reportError', report);
    return () => {
      vi.unstubAllGlobals();
    };
  });

  it.each([
    ['the first picture', []],
    ['a later picture', [photo]],
  ])('with %s refused should report it and draw the same one with WebGL', async (_, before) => {
    const { graphics, contexts, surface, remove, start } = setUpWebGpu();
    await start();
    for (const picture of before) graphics.paint(picture);
    const refusal = new Error('refused');
    surface.draw.mockImplementation(() => {
      throw refusal;
    });

    graphics.paint(moved);

    expect([graphics.webGpu, graphics.status, contexts.length]).toEqual(['failed', 'ok', 2]);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(report.mock.calls).toEqual([[refusal]]);
  });
});
