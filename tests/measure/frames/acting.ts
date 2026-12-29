import type { Page } from '@playwright/test';
import { middleOf, quiet } from '../engine/playground.ts';

export interface Frames {
  /** Frames in which the page has really drawn something. */
  readonly drawn: number;
  /** Milliseconds the page computes per frame. */
  readonly computing: number[];
  /** Milliseconds from picture to picture on the screen, whether or not the page draws anything. */
  readonly intervals: number[];
  /** Movements that each should be seen in a picture of their own, 0 if nobody has counted them. */
  readonly steps: number;
}

/** Counts from now on how often the page draws something, with WebGL 2 or with WebGPU. */
function watchDrawing(page: Page): Promise<void> {
  return page.evaluate(() => {
    const { prototype } = WebGL2RenderingContext;
    const draw = Reflect.get(prototype, 'drawArraysInstanced');
    // Browsers without WebGPU lack the whole class, whatever its type says.
    const pass = 'GPURenderPassEncoder' in window ? GPURenderPassEncoder.prototype : null;
    const drawInPass = pass === null ? null : Reflect.get(pass, 'draw');
    window.drawing = {
      calls: 0,
      stop: () => {
        prototype.drawArraysInstanced = draw;
        if (pass !== null && drawInPass !== null) pass.draw = drawInPass;
      },
    };
    prototype.drawArraysInstanced = function (...parameters) {
      window.drawing.calls += 1;
      draw.apply(this, parameters);
    };
    if (pass === null || drawInPass === null) return;
    pass.draw = function (...parameters) {
      window.drawing.calls += 1;
      drawInPass.apply(this, parameters);
    };
  });
}

/** Counts frames while something happens. */
export async function framesDuring(page: Page, act: () => Promise<void>): Promise<Frames> {
  await watchDrawing(page);
  await page.evaluate(() => {
    const original = window.requestAnimationFrame.bind(window);
    const counted: Counted = {
      computing: [],
      pictures: [],
      original,
      steps: 0,
      drawn: 0,
      isOver: false,
    };
    window.counted = counted;
    // The page only asks for a frame when there is something to draw. Between two of those the time
    // would tell how often something happens, not whether the screen has missed a picture.
    const count = (time: number): void => {
      counted.pictures.push(time);
      if (!counted.isOver) original(count);
    };
    original(count);
    window.requestAnimationFrame = (callback) =>
      original((time) => {
        const { calls } = window.drawing;
        const start = performance.now();
        callback(time);
        counted.computing.push(performance.now() - start);
        if (window.drawing.calls > calls) counted.drawn += 1;
      });
  });
  await act();
  return page.evaluate(async () => {
    const { counted } = window;
    // What follows the last event is often the slowest picture, and only the next one ends it.
    for (let left = 2; left > 0; left -= 1) {
      await new Promise((resolve) => {
        counted.original(resolve);
      });
    }
    counted.isOver = true;
    window.requestAnimationFrame = counted.original;
    window.drawing.stop();
    const { computing, drawn, pictures, steps } = counted;
    return {
      computing,
      drawn,
      steps,
      intervals: pictures.slice(1).map((time, index) => time - (pictures[index] ?? 0)),
    };
  });
}

interface Counted {
  readonly computing: number[];
  readonly pictures: number[];
  readonly original: typeof window.requestAnimationFrame;
  steps: number;
  drawn: number;
  isOver: boolean;
}

declare global {
  interface Window {
    counted: Counted;
    drawing: { calls: number; readonly stop: () => void };
  }
}

/** More events than frames, as real wheels and trackpads send them. */
export function turnWheel(
  page: Page,
  deltaX: number,
  deltaY: number,
  isZooming = false,
): Promise<void> {
  return page.evaluate(
    ([x, y, zooms]) =>
      new Promise<void>((resolve) => {
        const canvas = document.querySelector('[role=application]');
        let left = 200;
        const timer = window.setInterval(() => {
          canvas?.dispatchEvent(
            new WheelEvent('wheel', {
              deltaX: x,
              deltaY: y,
              // With Ctrl alone it would be two fingers on a trackpad, which zoom faster.
              metaKey: zooms,
              clientX: 960,
              clientY: 540,
              bubbles: true,
              cancelable: true,
            }),
          );
          left -= 1;
          if (left > 0) return;
          window.clearInterval(timer);
          window.setTimeout(resolve, 150);
        }, 8);
      }),
    [deltaX, deltaY, isZooming] as const,
  );
}

/** Without an object the pointer moves over the middle of the page. */
export async function dragObject(page: Page, index: number | null): Promise<void> {
  const { x, y } = index === null ? { x: 960, y: 480 } : await middleOf(page, index);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 120; step += 1) {
    // One step per frame, however fast the browser is. One after the other would take two.
    await Promise.all([
      page.mouse.move(x + Math.sin(step / 12) * 200, y + step),
      page.evaluate(
        () =>
          new Promise((resolve) => {
            window.counted.steps += 1;
            window.counted.original(resolve);
          }),
      ),
    ]);
  }
  await page.mouse.up();
}

export function percentile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
}

export interface Action {
  readonly name: string;
  readonly prepare?: (page: Page) => Promise<void>;
  readonly act: (page: Page) => Promise<void>;
}

/** What people do most on a board that is completely in view. */
export const actions: readonly Action[] = [
  { name: 'moving the view', act: (page) => turnWheel(page, 2, 1.5) },
  { name: 'zooming in', act: (page) => turnWheel(page, 0, -8, true) },
  {
    name: 'moving the zoomed view',
    prepare: (page) =>
      page.evaluate(() => {
        const { camera } = window.playground.engine;
        camera.jumpTo({ center: camera.view.center, zoom: 0.6 });
      }),
    act: (page) => turnWheel(page, 9, 5),
  },
  { name: 'dragging one object', act: (page) => dragObject(page, 40) },
  {
    name: 'dragging everything',
    prepare: (page) =>
      page.evaluate(() => {
        const { engine, ids } = window.playground;
        engine.select(ids());
      }),
    act: (page) => dragObject(page, 40),
  },
];

/** What a person feels: how long the page computes, and how far apart the pictures are. */
export interface Summary {
  readonly name: string;
  /** Pictures the page has drawn. */
  readonly frames: number;
  /** Pictures of the screen. */
  readonly pictures: number;
  /** Share of the movements that nobody has seen. */
  readonly skippedShare: number;
  readonly computingMedian: number;
  readonly computing95: number;
  readonly computingMost: number;
  readonly interval95: number;
  /** Share of the pictures that took longer than allowed. Those in which nothing happens do not count. */
  readonly slowShare: number;
  readonly intervalMost: number;
}

/** Counts the frames of one action, which has to draw something. The page has to be quiet before. */
export async function measure(
  page: Page,
  name: string,
  act: () => Promise<void>,
  slow: number,
): Promise<Summary> {
  const { computing, drawn, intervals, steps } = await framesDuring(page, act);
  // Without a picture every goal would be met.
  if (drawn === 0) throw new Error(`Nothing was drawn while ${name}`);
  return {
    name,
    frames: computing.length,
    pictures: intervals.length,
    skippedShare: steps === 0 ? 0 : Math.max(0, 1 - computing.length / steps),
    computingMedian: percentile(computing, 0.5),
    computing95: percentile(computing, 0.95),
    computingMost: Math.max(...computing),
    interval95: percentile(intervals, 0.95),
    slowShare:
      intervals.filter((interval) => interval > slow).length /
      Math.min(computing.length, intervals.length),
    intervalMost: Math.max(...intervals),
  };
}

/** Does all of it one after the other, each time with the whole board in view. */
export async function perform(
  page: Page,
  chosen: readonly Action[],
  slow: number,
): Promise<Summary[]> {
  const results: Summary[] = [];
  for (const { name, prepare, act } of chosen) {
    await page.evaluate(() => {
      const { engine } = window.playground;
      engine.setTool('select', false);
      engine.select([]);
      engine.camera.show('all');
    });
    await prepare?.(page);
    await quiet(page);
    results.push(await measure(page, name, () => act(page), slow));
  }
  return results;
}
