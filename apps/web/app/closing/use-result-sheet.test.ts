import type { BoardObject } from '@zukumi/model';
import type { PeopleOnBoard } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { boardObject, runIn, viewOf } from '../board/test-support';
import { useResultSheet } from './use-result-sheet';

const people: PeopleOnBoard = {
  people: [{ id: 'jonas', name: 'Jonas Perlich', color: 'ocean', label: null }],
  assignable: ['jonas'],
};
const nobody: PeopleOnBoard = { people: [], assignable: [] };
const frame = (isVeiled: boolean): BoardObject =>
  boardObject('frame', { isVeiled }, { id: 'f', text: 'Ideas' });
const card = boardObject(
  'card',
  { parent: 'f', assignee: 'jonas', done: false },
  { id: 'c', text: 'Buy seeds' },
);

const view = shallowRef(viewOf(frame(false), card));
const mayName = shallowRef(true);
const loadPeople = vi.fn<() => Promise<PeopleOnBoard>>();
const onMissing = vi.fn<(error: unknown) => void>();
let scope: EffectScope;

function open(): ReturnType<typeof useResultSheet> {
  return runIn(scope, () =>
    useResultSheet({
      source: () => ({ view: view.value, vote: null, isHidden: () => false }),
      mayName: () => mayName.value,
      loadPeople,
      onMissing,
    }),
  );
}

beforeEach(() => {
  view.value = viewOf(frame(false), card);
  mayName.value = true;
  loadPeople.mockReset().mockResolvedValue(people);
  onMissing.mockReset();
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
});

it('WRK-13 AK2: with a frame hidden while the sheet is open should take its contents off the sheet', () => {
  const { sheet } = open();
  expect(sheet.value.steps.map(({ text }) => text)).toEqual(['Buy seeds']);

  view.value = viewOf(frame(true), card);

  expect(sheet.value.steps).toEqual([]);
  expect(sheet.value.frames).toEqual([]);
});

it('WRK-04 AK14: with names protected while the sheet is open should forget them until they may be shown again', async () => {
  const { onBoard } = open();
  await vi.waitFor(() => {
    expect(onBoard.value).toEqual(people);
  });

  mayName.value = false;
  await nextTick();
  expect(onBoard.value).toEqual(nobody);

  mayName.value = true;
  await vi.waitFor(() => {
    expect(onBoard.value).toEqual(people);
  });
});

it('WRK-04 AK14: with names that arrive after they were protected should not show them', async () => {
  const answer = Promise.withResolvers<PeopleOnBoard>();
  loadPeople.mockReturnValue(answer.promise);
  const { onBoard } = open();
  expect(onBoard.value).toBeNull();

  mayName.value = false;
  await nextTick();
  answer.resolve(people);
  await answer.promise;
  await nextTick();

  expect(onBoard.value).toEqual(nobody);
});

it('WRK-12 AK2: with names that cannot be loaded should say so and go on without them', async () => {
  const error = new Error('offline');
  loadPeople.mockRejectedValue(error);

  const { onBoard } = open();

  await vi.waitFor(() => {
    expect(onBoard.value).toEqual(nobody);
  });
  expect(onMissing).toHaveBeenCalledExactlyOnceWith(error);
});
