import { beforeEach, expect, it, vi } from 'vitest';
import type { DrawGroup } from '../kinds/draw-item.ts';
import { testMeasure } from '../test-support.ts';
import type { Drawing } from './drawing.ts';
import { toPng } from './to-png.ts';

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
    save: () => undefined,
    restore: () => undefined,
    setTransform: () => undefined,
    fillRect: () => happened.push('background'),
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
    getContext: () => context,
    toBlob: (done: (blob: Blob) => void) => {
      happened.push('file');
      done(new Blob());
    },
  };
  const groups = Array.from({ length: objects }, (_, index): DrawGroup => ({
    ...{ object: String(index), opacity: 1, items: [], bounds: view },
    matrix: [index, 0, 0, 1, 0, 0],
  }));
  const drawing: Drawing = { title: null, view, groups, reading: [], order: [] };
  const document = { createElement: () => canvas } as unknown as Document;
  await toPng(drawing, look, { document, measure: testMeasure, images: new Map() });
  return happened;
}

it('Q-05: with a large picture should let the page go on in between and lose nothing', async () => {
  const happened = await drawn(7);

  expect(happened.filter((what) => what !== 'page')).toEqual([
    'background',
    ...Array.from({ length: 7 }, (_, index) => `object ${String(index)}`),
    'file',
  ]);
  expect(happened.indexOf('page')).toBeGreaterThan(happened.indexOf('object 2'));
  expect(happened.indexOf('page')).toBeLessThan(happened.indexOf('object 6'));
});

it('Q-05: with the timers held back, as browsers do on a hidden page, should finish all the same', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });

  const happened = await drawn(7).finally(() => vi.useRealTimers());

  expect(happened.at(-1)).toBe('file');
});

it('with a small picture should draw it in one go', async () => {
  expect(await drawn(2)).toEqual(['background', 'object 0', 'object 1', 'file']);
});
