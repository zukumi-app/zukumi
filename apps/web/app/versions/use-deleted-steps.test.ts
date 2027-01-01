import { standaloneCopies, type DocumentView } from '@zukumi/model';
import type { DeletedStep, Page } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { boardObject, runIn, viewOf } from '../board/test-support';
import { useDeletedSteps } from './use-deleted-steps';

const frame = boardObject('frame', { isVeiled: false }, { id: 'f', text: 'Later' });
const veiled = boardObject('frame', { isVeiled: true }, { id: 'f', text: 'Later' });
const note = boardObject('note', { parent: 'f' }, { id: 'n', text: 'Surprise' });
// The server sends copies, which no longer name the frame.
const copies = standaloneCopies([note], (id) => (id === frame.id ? frame : undefined));
const step: DeletedStep = {
  ...{ seq: 1, at: '2026-12-29T08:00:00.000Z', ids: ['n'], objects: copies, fingerprint: 'n' },
};
const pageOf = (items: DeletedStep[], next: string | null = null): Page<DeletedStep> => ({
  items,
  next,
});

const view = shallowRef<DocumentView | null>(null);
const load = vi.fn<(cursor: string | null) => Promise<Page<DeletedStep>>>();
let scope: EffectScope;

beforeEach(() => {
  view.value = viewOf(frame);
  load.mockReset();
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
});

it('WRK-13 AK2: with a frame hidden something was deleted from should take it off the list and ask again', async () => {
  const again = Promise.withResolvers<Page<DeletedStep>>();
  load.mockResolvedValueOnce(pageOf([step])).mockReturnValueOnce(again.promise);
  const steps = runIn(scope, () => useDeletedSteps(load, () => view.value));
  await steps.reload();
  expect(steps.items.value).toEqual([step]);

  view.value = viewOf(veiled);
  await vi.waitFor(() => {
    expect(steps.items.value).toBeNull();
  });

  again.resolve(pageOf([]));
  await vi.waitFor(() => {
    expect(steps.items.value).toEqual([]);
  });
});

it('WRK-13 AK2: with the list there before the board should ask again once the board is there', async () => {
  view.value = null;
  load.mockResolvedValueOnce(pageOf([step])).mockResolvedValueOnce(pageOf([]));
  const steps = runIn(scope, () => useDeletedSteps(load, () => view.value));
  await steps.reload();

  view.value = viewOf(veiled);

  await vi.waitFor(() => {
    expect(steps.items.value).toEqual([]);
  });
  expect(load).toHaveBeenCalledTimes(2);
});

it('WRK-13 AK2: with a frame hidden while more is loading should not bring back what lay in it', async () => {
  const more = Promise.withResolvers<Page<DeletedStep>>();
  load
    .mockResolvedValueOnce(pageOf([step], 'cursor'))
    .mockReturnValueOnce(more.promise)
    .mockResolvedValueOnce(pageOf([]));
  const steps = runIn(scope, () => useDeletedSteps(load, () => view.value));
  await steps.reload();
  const loading = steps.loadMore();
  view.value = viewOf(veiled);
  await vi.waitFor(() => {
    expect(steps.items.value).toEqual([]);
  });

  more.resolve(pageOf([{ ...step, seq: 0 }]));
  await loading;

  expect(steps.items.value).toEqual([]);
});
