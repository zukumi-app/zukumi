import type { Id, Rect } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { useSlideView } from './use-slide-view';

const viewAt = (x: number): BoardView => ({ center: { x, y: 0 }, zoom: 1 });
const places: Readonly<Record<Id, BoardView>> = { a: viewAt(100), b: viewAt(200) };
const areaAt = (x: number): Rect => ({ x, y: 0, width: 400, height: 300 });
const slide = shallowRef<Id | null>(null);
const area = shallowRef<Rect | null>(null);
const width = shallowRef(1000);
const barHeight = shallowRef(0);
const view = shallowRef<BoardView | null>(null);
const isWriting = shallowRef(false);
const isDragging = shallowRef(false);
const strayed = vi.fn<() => void>();
const fill = vi.fn<(id: Id) => BoardView | null>();
let isLayingOut = false;
let waiting = (): void => undefined;
let scope: EffectScope;

beforeEach(() => {
  isLayingOut = false;
  slide.value = 'a';
  area.value = areaAt(0);
  width.value = 1000;
  barHeight.value = 0;
  view.value = viewAt(0);
  isWriting.value = false;
  isDragging.value = false;
  strayed.mockReset();
  fill.mockReset().mockImplementation((id) => {
    view.value = places[id] ?? null;
    return view.value;
  });
  scope = effectScope();
  scope.run(() => {
    useSlideView({
      slide: () => slide.value,
      size: () => String(width.value),
      room: () => barHeight.value,
      current: () => view.value,
      view,
      area: () => area.value,
      isWriting: () => isWriting.value,
      isBusy: () => isWriting.value || isDragging.value,
      fill,
      strayed,
      afterLayout: (run) => {
        waiting = run;
        if (!isLayingOut) run();
      },
    });
  });
  return () => {
    scope.stop();
  };
});

it('WRK-11 AK1: with the next slide should show it', async () => {
  slide.value = 'b';
  await nextTick();

  expect(fill).toHaveBeenLastCalledWith('b');
  expect(strayed).not.toHaveBeenCalled();
});

it.each([
  ['moved', areaAt(5_000)],
  ['made larger', { ...areaAt(0), width: 900 }],
])('WRK-11 AK1: with the slide %s should fit it again', async (_case, changed) => {
  area.value = changed;
  await nextTick();

  expect(fill).toHaveBeenCalledTimes(2);
  expect(strayed).not.toHaveBeenCalled();
});

it('WRK-11 AK1: with the slide gone should leave the view alone until it is back', async () => {
  area.value = null;
  await nextTick();
  const whileGone = fill.mock.calls.length;
  area.value = areaAt(0);
  await nextTick();

  expect([whileGone, fill.mock.calls.length]).toEqual([1, 2]);
});

it('WRK-11 AK5: with more room should fit the slide again', async () => {
  width.value = 1400;
  await nextTick();

  expect(fill).toHaveBeenCalledTimes(2);
});

it('WRK-11 AK5: with the board moved by a new size should stay with the slide', async () => {
  isLayingOut = true;
  width.value = 1400;
  await nextTick();
  view.value = viewAt(130);
  await nextTick();

  waiting();

  expect(strayed).not.toHaveBeenCalled();
  expect(view.value).toEqual(places['a']);
});

it('WRK-11 AK1: with the board moved while a bar appears should say so as well', async () => {
  isLayingOut = true;
  barHeight.value = 60;
  await nextTick();
  fill.mockClear();

  view.value = viewAt(130);
  await nextTick();

  expect(strayed).toHaveBeenCalledOnce();
  expect(fill).not.toHaveBeenCalled();
});

it('WRK-11 AK1: with the board moved should say so', async () => {
  isDragging.value = true;
  view.value = viewAt(130);
  await nextTick();

  expect(strayed).toHaveBeenCalledOnce();
});

it('WRK-11 AK3: with the next slide while writing should wait for the end of it', async () => {
  isWriting.value = true;
  slide.value = 'b';
  await nextTick();
  expect(fill).not.toHaveBeenCalledWith('b');

  isWriting.value = false;
  await nextTick();

  expect(fill).toHaveBeenLastCalledWith('b');
});

it('WRK-11 AK3: with the board moved by the keyboard of a phone should come back', async () => {
  isWriting.value = true;
  view.value = viewAt(130);
  await nextTick();

  isWriting.value = false;
  await nextTick();

  expect(strayed).not.toHaveBeenCalled();
  expect(fill).toHaveBeenCalledTimes(2);
});
