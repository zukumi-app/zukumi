import type { EngineState } from '@zukumi/engine';
import type { Rect } from '@zukumi/model';
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { FakeEngine, mountSetup } from '../board/test-support';
import { noticeRoom, useNoticeRoom } from './use-notice-room';

const canvas: Rect = { x: 0, y: 56, width: 1280, height: 664 };
const toolbar: Rect = { x: 400, y: 580, width: 460, height: 72 };
const selected: Rect = { x: 500, y: 300, width: 200, height: 200 };
const selectionBar: Rect = { x: 480, y: 230, width: 560, height: 48 };

let leave: () => void = () => undefined;
afterEach(() => {
  leave();
  vi.unstubAllGlobals();
});

function open({ isTouch = false, isWriting = false, bar = null as Rect | null } = {}) {
  vi.stubGlobal('matchMedia', () => ({ matches: isTouch }));
  const { state } = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  const engineState = shallowRef<EngineState | null>(state);
  const { unmount } = mountSetup(() => {
    useNoticeRoom({
      canvas: shallowRef(canvas),
      bars: shallowRef([toolbar]),
      engineState,
      selectionBar: () => bar,
      isWriting: () => isWriting,
    });
  });
  leave = unmount;
  const show = async (change: Partial<EngineState>): Promise<void> => {
    engineState.value = { ...state, ...engineState.value, ...change };
    await nextTick();
  };
  return { show };
}

it('with a board open should tell notices what to leave free', () => {
  open();

  expect(noticeRoom.value).toEqual({ canvas, bars: [toolbar], selection: [] });
});

it('with an object selected should keep it and its bar free', async () => {
  const { show } = open({ bar: selectionBar });

  await show({ selectionBounds: selected });

  expect(noticeRoom.value?.selection).toEqual([selected, selectionBar]);
});

it('with an object being dragged should let notices stand still until it lies', async () => {
  const { show } = open();
  await show({ gesture: 'move', selectionBounds: selected });
  const during = noticeRoom.value?.selection;

  await show({ gesture: 'none', selectionBounds: { ...selected, x: 900 } });

  expect(during).toEqual([]);
  expect(noticeRoom.value?.selection).toEqual([{ ...selected, x: 900 }]);
});

it('with someone writing on a touch screen should keep the half with the keyboard free', () => {
  open({ isTouch: true, isWriting: true });

  expect(noticeRoom.value?.bars).toEqual([toolbar, { x: 0, y: 332, width: 1280, height: 332 }]);
});

it('with someone writing at a computer should use the whole canvas', () => {
  open({ isWriting: true });

  expect(noticeRoom.value?.bars).toEqual([toolbar]);
});

it('with the board left should give notices their usual place again', () => {
  open();

  leave();

  expect(noticeRoom.value).toBeNull();
});
