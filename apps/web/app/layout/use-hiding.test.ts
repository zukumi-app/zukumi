import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { useHiding } from './use-hiding';

vi.mock(import('vue'), async (original) => ({
  ...(await original()),
  onBeforeUnmount: vi.fn<() => void>(),
}));

let scope: EffectScope;
let move: (event: Pick<PointerEvent, 'clientX' | 'clientY'>) => void;
const canvas = { x: 0, y: 0, width: 1200, height: 800 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('addEventListener', (_name: string, listener: typeof move) => {
    move = listener;
  });
  scope = effectScope();
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start(hides: boolean) {
  const isNeeded = shallowRef(false);
  const hiding = scope.run(() =>
    useHiding({
      hides: () => hides,
      isNeeded: () => isNeeded.value,
      side: () => 'left',
      canvas: () => canvas,
    }),
  );
  if (hiding === undefined) throw new Error('The scope has ended');
  return { ...hiding, isNeeded };
}

const at = (x: number, y: number) => ({ clientX: x, clientY: y });

it('PER-02 AK5: with the pointer at the edge should show the hidden toolbar', async () => {
  const { isShown } = start(true);
  expect(isShown.value).toBe(false);

  move(at(10, 400));
  await nextTick();

  expect(isShown.value).toBe(true);
});

it('PER-02 AK5: with the pointer gone should hide the toolbar after a moment', async () => {
  const { isShown } = start(true);
  move(at(10, 400));
  await nextTick();
  move(at(600, 400));
  await nextTick();
  expect(isShown.value).toBe(true);

  vi.advanceTimersByTime(1500);

  expect(isShown.value).toBe(false);
});

it('PER-02 AK5: with the focus inside should keep the toolbar', async () => {
  const { isShown, hold } = start(true);

  hold(true);
  await nextTick();
  vi.advanceTimersByTime(5000);

  expect(isShown.value).toBe(true);
});

it('PER-02 AK5: with hiding switched off should always show the toolbar', () => {
  expect(start(false).isShown.value).toBe(true);
});
