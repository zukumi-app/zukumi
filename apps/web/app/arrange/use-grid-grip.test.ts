import type { EngineState } from '@zukumi/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { FakeEngine } from '../board/test-support';
import { useGridGrip } from './use-grid-grip';

const session = { columns: 2, step: vi.fn(), widen: vi.fn(), finish: vi.fn(), cancel: vi.fn() };
let page: EventTarget;
let engine: FakeEngine;
let gesture: ReturnType<typeof shallowRef<EngineState['gesture']>>;
let grip: ReturnType<typeof useGridGrip>;
let scope: EffectScope;

const pointer = (clientX: number) => ({ clientX });
const send = (type: string, values: object = {}): void => {
  page.dispatchEvent(Object.assign(new Event(type), values));
};

beforeEach(() => {
  vi.resetAllMocks();
  page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  engine = new FakeEngine({ onIntent: vi.fn<() => void>(), onState: vi.fn<() => void>() });
  engine.formGrid.mockReturnValue(session);
  gesture = shallowRef<EngineState['gesture']>('none');
  const desk = { engine };
  scope = effectScope();
  scope.run(() => {
    grip = useGridGrip({ desk: () => desk, gesture: () => gesture.value ?? 'none' });
  });
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

it('ZFL-08 AK7: with a click should save the closest grid and return to the board', () => {
  grip.arrange();

  expect(session.finish).toHaveBeenCalledOnce();
  expect(session.step).not.toHaveBeenCalled();
  expect(engine.focus).toHaveBeenCalled();
  expect(grip.columns.value).toBeNull();
});

it('ZFL-08 AK7: with nothing to put in order should do nothing', () => {
  engine.formGrid.mockReturnValue(null);

  grip.arrange();

  expect(grip.columns.value).toBeNull();
  expect(engine.focus).not.toHaveBeenCalled();
});

it('ZFL-08 AK7: with an arrow key should name the columns and save nothing yet', () => {
  grip.step(1);

  expect(session.step).toHaveBeenCalledExactlyOnceWith(1);
  expect(grip.columns.value).toBe(2);
  expect(session.finish).not.toHaveBeenCalled();
});

it('ZFL-08 AK7: with Enter after arrow keys should save the chosen grid', () => {
  grip.step(1);
  grip.step(1);

  grip.arrange();

  expect(engine.formGrid).toHaveBeenCalledOnce();
  expect(session.finish).toHaveBeenCalledOnce();
});

it('ZFL-08 AK7: with a pull should follow the pointer and save when it lets go', () => {
  grip.drag(pointer(500));

  send('pointermove', { clientX: 620, buttons: 1 });
  send('pointerup');
  send('pointermove', { clientX: 900, buttons: 1 });

  expect(session.widen).toHaveBeenLastCalledWith(120);
  expect(session.finish).toHaveBeenCalledOnce();
});

it('ZFL-08 AK7: with the pointer let go outside the window should save the grid it showed', () => {
  grip.drag(pointer(500));
  send('pointermove', { clientX: 620, buttons: 1 });

  send('pointermove', { clientX: 0, buttons: 0 });

  expect(session.widen).toHaveBeenLastCalledWith(120);
  expect(session.finish).toHaveBeenCalledOnce();
  expect(grip.columns.value).toBeNull();
});

it.each([
  ['Escape', 'keydown', { key: 'Escape' }],
  ['the pointer lost', 'pointercancel', {}],
])('ZFL-08 AK7: with %s during a pull should save nothing', (_, type, values) => {
  grip.drag(pointer(500));

  send(type, values);
  send('pointerup');

  expect(session.cancel).toHaveBeenCalledOnce();
  expect(session.finish).not.toHaveBeenCalled();
  expect(grip.columns.value).toBeNull();
});

it('with another gesture on the board should forget the grid', async () => {
  grip.step(1);
  gesture.value = 'grid';
  await nextTick();

  gesture.value = 'none';
  await nextTick();

  expect(grip.columns.value).toBeNull();
});
