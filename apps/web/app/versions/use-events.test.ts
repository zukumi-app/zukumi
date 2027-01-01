import type { DocumentView, Right } from '@zukumi/model';
import type { BoardEvent, Page } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { boardObject, runIn, viewOf } from '../board/test-support';
import { useEvents } from './use-events';

const frame = boardObject('frame', { isVeiled: false }, { id: 'f' });
const veiled = boardObject('frame', { isVeiled: true }, { id: 'f' });
const note = boardObject('note', {}, { id: 'n' });
const hidden: [string, () => DocumentView][] = [
  ['veiled', () => viewOf(veiled, note)],
  ['gone with what holds it', () => viewOf(note)],
];
const started = (id: string, question: string): BoardEvent => ({
  ...{ id, at: '2026-12-30T08:00:00.000Z', by: null, person: null },
  happening: { kind: 'vote_started', question },
});
const pageOf = (items: BoardEvent[], next: string | null = null): Page<BoardEvent> => ({
  items,
  next,
});

const view = shallowRef<DocumentView | null>(null);
const load = vi.fn<(cursor: string | null) => Promise<Page<BoardEvent>>>();
const right = shallowRef<Right>('full');
let scope: EffectScope;

const follow = () =>
  useEvents(
    load,
    () => view.value,
    () => right.value,
  );

beforeEach(() => {
  view.value = viewOf(frame, note);
  right.value = 'full';
  load.mockReset();
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
});

it.each(hidden)(
  'WRK-13 AK2: with a frame %s should take the events off the list and ask again',
  async (_, without) => {
    const again = Promise.withResolvers<Page<BoardEvent>>();
    load
      .mockResolvedValueOnce(pageOf([started('a', 'Which surprise?')]))
      .mockReturnValueOnce(again.promise);
    const events = runIn(scope, follow);
    await events.reload();

    view.value = without();

    await vi.waitFor(() => {
      expect(events.items.value).toBeNull();
    });
    again.resolve(pageOf([started('a', '')]));
    await vi.waitFor(() => {
      expect(events.items.value).toEqual([started('a', '')]);
    });
  },
);

it.each(hidden)(
  'WRK-13 AK2: with a frame %s while more is loading should not bring back an earlier question',
  async (_, without) => {
    const more = Promise.withResolvers<Page<BoardEvent>>();
    load
      .mockResolvedValueOnce(pageOf([started('b', '')], 'cursor'))
      .mockReturnValueOnce(more.promise)
      .mockResolvedValueOnce(pageOf([started('b', '')]));
    const events = runIn(scope, follow);
    await events.reload();
    const loading = events.loadMore();
    view.value = without();
    await vi.waitFor(() => {
      expect(load).toHaveBeenCalledTimes(3);
    });

    more.resolve(pageOf([started('a', 'Which surprise?')]));
    await loading;
    await nextTick();

    expect(events.items.value).toEqual([started('b', '')]);
  },
);

it('WRK-13 AK2: with the list there before the board should ask again once the board is there', async () => {
  view.value = null;
  load
    .mockResolvedValueOnce(pageOf([started('a', 'Which surprise?')]))
    .mockResolvedValueOnce(pageOf([started('a', '')]));
  const events = runIn(scope, follow);
  await events.reload();

  view.value = viewOf(note);

  await vi.waitFor(() => {
    expect(events.items.value).toEqual([started('a', '')]);
  });
});

it.each(hidden)(
  'WRK-13: with a frame that was %s shown again should bring the question back',
  async (_, without) => {
    view.value = without();
    load
      .mockResolvedValueOnce(pageOf([started('a', '')]))
      .mockResolvedValueOnce(pageOf([started('a', 'Which surprise?')]));
    const events = runIn(scope, follow);
    await events.reload();

    view.value = viewOf(frame, note);

    await vi.waitFor(() => {
      expect(events.items.value).toEqual([started('a', 'Which surprise?')]);
    });
  },
);

it('SVE-08 AK2: with fewer rights than before should take the events off the list and ask again', async () => {
  const again = Promise.withResolvers<Page<BoardEvent>>();
  const shared: BoardEvent = {
    ...{ id: 'b', at: '2026-12-30T08:00:00.000Z', by: null, person: null },
    happening: { kind: 'link_revoked' },
  };
  load.mockResolvedValueOnce(pageOf([started('a', ''), shared])).mockReturnValueOnce(again.promise);
  const events = runIn(scope, follow);
  await events.reload();

  right.value = 'view';
  await nextTick();
  const whileAsking = events.items.value;
  again.resolve(pageOf([started('a', '')]));

  expect(whileAsking).toBeNull();
  await vi.waitFor(() => {
    expect(events.items.value).toEqual([started('a', '')]);
  });
});

it('with a note deleted should not ask again', async () => {
  load.mockResolvedValue(pageOf([started('a', 'Which first?')]));
  const events = runIn(scope, follow);
  await events.reload();

  view.value = viewOf(frame);
  await nextTick();

  expect(load).toHaveBeenCalledOnce();
  expect(events.items.value).toHaveLength(1);
});
