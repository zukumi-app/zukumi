import { beforeEach, expect, it, vi } from 'vitest';
import type { DrawGroup } from '../kinds/draw-item.ts';
import { noCanvas, quietPencil, testMeasure } from '../test-support.ts';
import { Turns } from '../turns.ts';
import type { Drawing } from './drawing.ts';
import { toPng } from './to-png.ts';
import { range } from '../range.ts';

const view = { x: 0, y: 0, width: 100, height: 100 };
const look = { scheme: 'light', notePaper: 'flat', background: true, scale: 1 } as const;
let now: number;

beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  return () => {
    vi.restoreAllMocks();
  };
});

/** Every object takes four milliseconds. What happens on the page is noted along with the drawing. */
async function drawn(objects: number): Promise<string[]> {
  const happened: string[] = [];
  const context = {
    ...quietPencil,
    fillRect: () => {
      happened.push('background');
    },
    transform: (left: number) => {
      now += 4;
      happened.push(`object ${String(left)}`);
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        happened.push('page');
        port1.close();
      };
      port2.postMessage(null);
    },
  };
  const canvas = {
    ...{ width: 0, height: 0 },
    getContext: () => context,
    toBlob: (done: (blob: Blob) => void) => {
      happened.push('file');
      done(new Blob());
    },
  };
  const groups = range(objects).map((index): DrawGroup => ({
    ...{ object: String(index), opacity: 1, items: [], bounds: view },
    matrix: [index, 0, 0, 1, 0, 0],
  }));
  const drawing: Drawing = { title: null, view, groups, reading: [], order: [] };
  const document = { createElement: noCanvas };
  const tools = { document, measure: testMeasure, images: new Map() };
  await toPng(drawing, look, tools, canvas);
  return happened;
}

it('Q-05: with a large picture should let the page go on in between and lose nothing', async () => {
  const pass = vi.spyOn(Turns.prototype, 'pass');

  const happened = await drawn(7);

  expect(happened.filter((what) => what !== 'page')).toEqual([
    'background',
    ...range(7).map((index) => `object ${String(index)}`),
    'file',
  ]);
  // Three objects fill a turn, so there is a pause after the third and after the sixth.
  expect(pass).toHaveBeenCalledTimes(2);
  expect(happened.indexOf('page')).toBeGreaterThan(happened.indexOf('object 2'));
  expect(happened.indexOf('page')).toBeLessThan(happened.indexOf('object 6'));
});

it('Q-05: with the timers held back, as browsers do on a hidden page, should finish all the same', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });

  const happened = await drawn(7).finally(() => {
    vi.useRealTimers();
  });

  expect(happened.at(-1)).toBe('file');
});

it('with a small picture should draw it in one go', async () => {
  expect(await drawn(2)).toEqual(['background', 'object 0', 'object 1', 'file']);
});
