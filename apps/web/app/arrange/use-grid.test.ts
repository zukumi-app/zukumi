import type { BoardObject, Operation } from '@zukumi/model';
import { computed, nextTick, shallowRef } from 'vue';
import { expect, it, vi } from 'vitest';
import type { Desk } from '../board/desk';
import { boardObject, FakeEngine } from '../board/test-support';
import { useGrid } from './use-grid';

function openGrid() {
  const objects = shallowRef<BoardObject[]>(Array.from({ length: 5 }, () => boardObject('shape')));
  const engine = new FakeEngine({ onIntent: vi.fn(), onState: vi.fn() });
  const preview = vi.fn<Desk['preview']>();
  const operations: Operation[] = [{ op: 'set', object: 'a', props: { x: 1 } }];
  engine.arrangeAsGrid.mockImplementation(() => ({ objects: objects.value, operations }));
  const perform = vi.fn();
  // Only these are used.
  const desk = { engine, perform, preview } as unknown as Desk;
  const grid = useGrid({ desk: () => desk, movable: computed(() => objects.value) });
  return { grid, preview, perform, objects, operations };
}

it('ZFL-08 AK5: with a grid wanted should show it first and change nothing', () => {
  const { grid, preview, perform, objects } = openGrid();

  grid.start();

  expect(grid.columns.value).toBe(3);
  expect(preview).toHaveBeenLastCalledWith('grid', objects.value);
  expect(perform).not.toHaveBeenCalled();
});

it('ZFL-08 AK5: with the grid confirmed should change the board in one step', () => {
  const { grid, preview, perform, operations } = openGrid();
  grid.start();

  grid.confirm();

  expect(perform).toHaveBeenCalledExactlyOnceWith(operations);
  expect(preview).toHaveBeenLastCalledWith('grid', []);
  expect(grid.columns.value).toBeNull();
});

it('ZFL-08 AK5: with other columns chosen should stay between one and the number of objects', () => {
  const { grid } = openGrid();
  grid.start();

  grid.choose(0);
  expect(grid.columns.value).toBe(1);
  grid.choose(9);

  expect(grid.columns.value).toBe(5);
});

it('with something else selected meanwhile should give up the grid', async () => {
  const { grid, preview, objects } = openGrid();
  grid.start();

  objects.value = [];
  await nextTick();

  expect(grid.columns.value).toBeNull();
  expect(preview).toHaveBeenLastCalledWith('grid', []);
});
