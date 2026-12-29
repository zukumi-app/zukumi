import type { Rect } from '@zukumi/model';
import type { EngineState } from '@zukumi/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { FakeEngine, mountSetup } from '../board/test-support';
import { usePointerPlace } from './pointer-place';

/** Holds only itself. */
class FakeNode {
  contains(other: unknown): boolean {
    return other === this;
  }
  getBoundingClientRect(): Rect {
    return { x: 0, y: 0, width: 800, height: 600 };
  }
}

const canvas = new FakeNode();
let page: EventTarget;

beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal('document', page);
  vi.stubGlobal('Node', FakeNode);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const moved = { center: { x: 1000, y: 0 }, zoom: 2 };

function open(isThere = true) {
  const engine = new FakeEngine({ onIntent: vi.fn<() => void>(), onState: vi.fn<() => void>() });
  const state = shallowRef<EngineState | null>(
    isThere ? { ...engine.state, view: moved, goal: moved } : null,
  );
  return mountSetup(() => usePointerPlace(shallowRef(canvas), state));
}

function moveTo(clientX: number, clientY: number, target: object): void {
  const event = Object.assign(new Event('pointermove'), { clientX, clientY });
  Object.defineProperty(event, 'target', { value: target });
  page.dispatchEvent(event);
}

it('ZFL-16 AK2: with the pointer over the board should name the place below it, whatever the zoom', () => {
  const { result: place } = open();

  moveTo(500, 350, canvas);

  expect(place.current()).toEqual({ x: 1050, y: 25 });
});

it('ZFL-16 AK2: with the pointer gone to a panel should name the middle of the view', () => {
  const { result: place } = open();
  moveTo(500, 350, canvas);

  moveTo(20, 20, new FakeNode());

  expect(place.current()).toEqual({ x: 1000, y: 0 });
});

it('with no board to be seen yet should name no place', () => {
  const { result: place } = open(false);

  moveTo(500, 350, canvas);

  expect(place.current()).toBeUndefined();
});

it('with the board left should no longer follow the pointer', () => {
  const { result: place, unmount } = open();

  unmount();
  moveTo(500, 350, canvas);

  expect(place.current()).toEqual({ x: 1000, y: 0 });
});
