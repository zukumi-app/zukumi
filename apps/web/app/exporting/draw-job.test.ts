import type { Drawing } from '@zukumi/engine/export';
import { beforeEach, expect, it, vi } from 'vitest';
import { inBackground } from '../worker/background';
import { fakeWorker } from '../worker/test-support';
import { drawingHandlers, type DrawingJobs, type Wish } from './draw-job';

type Item = Drawing['groups'][number]['items'][number];

const view = { x: 0, y: 0, width: 400, height: 200 };
const line = {
  ...{ start: 0, end: 5, paragraph: 0, next: 5, hyphen: false, direction: 'ltr' as const },
  ...{ inset: 0, width: 60, pictures: [], marker: null },
  ...{ top: 0, height: 26, fontSize: 20 },
};
const look = { start: 0, end: 5, face: 'bold' as const, color: null, href: 'https://example.org' };
const run = { ...look, underline: true, strike: false };
const layout = {
  ...{ fontSize: 20, lineHeight: 26, offsetTop: 0, width: 60, overflows: false },
  lines: [
    { ...line, parts: [{ start: 0, end: 5, look: run, isPicture: false, inset: 0, width: 60 }] },
  ],
};
const items: Item[] = [
  { type: 'paper', width: 200, height: 200, scale: 1, color: 'note-salmon' },
  { type: 'ribbon', points: new Float32Array([0, 0, 2, 50, 60, 3]), color: 'ink', isMarker: false },
  {
    ...{ type: 'text', color: 'ink', x: 4, y: 4, scale: 1 },
    text: { paragraphs: ['Tools'], layout, boxWidth: 100 },
  },
];
const place = { matrix: [1, 0, 0, 1, 0, 0], bounds: view, opacity: 1 } as const;
const drawing: Drawing = {
  ...{ title: 'Tool wall', view, order: ['a'] },
  groups: Array.from({ length: 300 }, (_, index) => ({ object: String(index), ...place, items })),
  reading: [{ object: 'a', role: 'paragraph', alternative: null }],
};

const contentFor = (wish: Wish) => ({
  wish,
  drawings: [{ title: drawing.title, view, reading: drawing.reading, order: drawing.order }],
  facts: {
    habits: { fontScale: 1, letterScale: 1, roundsUp: true, hasSixtieths: false, language: 'en' },
    baselines: new Map([['20 26', 19]]),
  },
  fonts: [],
  images: new Map([['gone', null]]),
});
const groups = drawing.groups.map((group) => ({ drawing: 0, group }));

beforeEach(() => {
  const context = { measureText: (text: string) => ({ width: 11 * text.length }) };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  return () => {
    vi.unstubAllGlobals();
  };
});

const colors = { background: true, notePaper: 'flat', title: 'Tool wall', language: 'en' } as const;
it.each<[string, Wish]>([
  ['PDF', { format: 'pdf', options: { ...colors, scheme: 'light' } }],
  ['SVG', { format: 'svg', options: { ...colors, colors: 'light' } }],
])('SVE-05 AK1: with a worker should make the same %s byte for byte', async (_name, wish) => {
  const handlers = drawingHandlers({ document, addFonts: async () => Promise.resolve() });
  const inWorker = inBackground<DrawingJobs>({
    start: () => fakeWorker(handlers),
    here: async () => Promise.reject(new Error('The page must not do it')),
  });

  const there = await inWorker('draw', { content: contentFor(wish), items: groups });

  const here = await handlers.draw({ content: contentFor(wish), items: groups }, () => undefined);
  const [mine, theirs] = [await here.items[0]?.arrayBuffer(), await there.items[0]?.arrayBuffer()];
  expect(theirs?.byteLength).toBeGreaterThan(1_000);
  expect(new Uint8Array(theirs ?? [])).toEqual(new Uint8Array(mine ?? []));
});
