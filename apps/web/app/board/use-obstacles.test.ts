import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { mountSetup } from './test-support';
import { useObstacles } from './use-obstacles';

let resize: () => void;
const observe = vi.fn<(element: unknown) => void>();
const disconnect = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly observe = observe;
      readonly disconnect = disconnect;
      constructor(changed: () => void) {
        resize = changed;
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function box(x: number, y: number, width: number, height: number, dataset = {}): HTMLElement {
  const element = { dataset, getBoundingClientRect: () => ({ x, y, width, height }) };
  return element as unknown as HTMLElement;
}

function open(...bars: (HTMLElement | null)[]) {
  const canvas = box(0, 56, 1280, 664);
  const { result, unmount } = mountSetup(() =>
    useObstacles(
      shallowRef(canvas),
      bars.map((bar) => shallowRef(bar)),
    ),
  );
  return { ...result, unmount, canvas };
}

it('ZFL-02 AK1: with bars over the canvas should name their places as seen from its corner', () => {
  const { rects, size } = open(box(400, 636, 460, 72));

  resize();

  expect(size.value).toEqual({ x: 0, y: 56, width: 1280, height: 664 });
  expect(rects.value).toEqual([{ x: 400, y: 580, width: 460, height: 72 }]);
});

it('PER-01 AK3: with the board just opened should know the size of the canvas at once, but no bars yet', () => {
  const { rects, size } = open(box(400, 636, 460, 72));

  expect(size.value).toEqual({ x: 0, y: 56, width: 1280, height: 664 });
  expect(rects.value).toEqual([]);
});

it('ZUS-07 AK1: with the canvas not on the page yet should know its size only once it is there', () => {
  const canvas = { ...box(0, 0, 0, 0) };
  const { size } = mountSetup(() => useObstacles(shallowRef(canvas), [])).result;
  expect(size.value.width).toBe(0);

  Object.assign(canvas, box(0, 56, 1280, 664));
  resize();

  expect(size.value).toEqual({ x: 0, y: 56, width: 1280, height: 664 });
});

it('ZUS-07 AK1: with the page away for a moment should keep the size it had', () => {
  const canvas = { ...box(0, 56, 1280, 664) };
  const { size } = mountSetup(() => useObstacles(shallowRef(canvas), [])).result;

  Object.assign(canvas, box(0, 0, 0, 0));
  resize();

  expect(size.value).toEqual({ x: 0, y: 56, width: 1280, height: 664 });
});

it('ZFL-02 AK1: with a bar that comes later should notice when it changes its size', async () => {
  const canvas = box(0, 56, 1280, 664);
  const bar = shallowRef<HTMLElement | null>(null);
  mountSetup(() => useObstacles(shallowRef(canvas), [bar]));
  observe.mockClear();

  bar.value = box(400, 636, 460, 72);
  await nextTick();

  expect(observe.mock.calls).toEqual([[canvas], [bar.value]]);
});

it.each([
  { name: 'an empty bar', bar: box(0, 0, 0, 0) },
  { name: 'a bar that is not there', bar: null },
  { name: 'a bar that is away for the moment', bar: box(400, 636, 460, 72, { away: '' }) },
])('ZFL-02 AK1: with $name should leave nothing out', ({ bar }) => {
  const { rects } = open(bar);

  resize();

  expect(rects.value).toEqual([]);
});

it('ZFL-02 AK1: with the canvas and the bars there should notice when one changes its size', () => {
  const bar = box(400, 636, 460, 72);

  const { canvas } = open(bar, null);

  expect(observe.mock.calls).toEqual([[canvas], [bar]]);
});

it('with the board left should stop watching', () => {
  const { unmount } = open();

  unmount();

  expect(disconnect).toHaveBeenCalledTimes(1);
});
