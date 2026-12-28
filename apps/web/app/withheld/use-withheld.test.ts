import type { WithheldContents } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import * as routes from './routes';
import { useWithheld } from './use-withheld';

vi.mock('./routes');
const server = vi.mocked(routes);
const failed = vi.fn<() => void>();

const part = (id: string): WithheldContents => ({ id, type: 'frame', hiddenBy: null, objects: [] });

beforeEach(() => {
  vi.resetAllMocks();
  server.loadWithheld.mockResolvedValue({ parts: [part('first')], people: [] });
});

function follow({ isAllowed = true } = {}) {
  const [mayLook, turn] = [shallowRef(isAllowed), shallowRef(0)];
  const scope = effectScope();
  const withheld = scope.run(() =>
    useWithheld(
      'board',
      () => mayLook.value,
      () => turn.value,
      failed,
    ),
  );
  if (withheld === undefined) throw new Error('The scope has ended');
  return { ids: () => withheld.parts.value.map(({ id }) => id), mayLook, turn, scope };
}

it('WRK-13 AK1: with somebody who may see hidden contents should load them', async () => {
  const { ids } = follow();

  await vi.waitFor(() => {
    expect(ids()).toEqual(['first']);
  });
});

it('WRK-13 AK2: with nobody who may see them should not even ask', async () => {
  const { ids } = follow({ isAllowed: false });

  await nextTick();

  expect(server.loadWithheld).not.toHaveBeenCalled();
  expect(ids()).toEqual([]);
});

it('with something hidden or shown elsewhere should load again', async () => {
  const { ids, turn } = follow();
  server.loadWithheld.mockResolvedValue({ parts: [part('second')], people: [] });

  turn.value += 1;

  await vi.waitFor(() => {
    expect(ids()).toEqual(['second']);
  });
});

it('WRK-13 AK2: with the right gone should forget everything at once', async () => {
  const { ids, mayLook } = follow();
  await vi.waitFor(() => {
    expect(ids()).toEqual(['first']);
  });

  mayLook.value = false;
  await nextTick();

  expect(ids()).toEqual([]);
});

it('WRK-13 AK2: with an answer that comes after the right has gone should not use it', async () => {
  let answer: (list: Awaited<ReturnType<typeof routes.loadWithheld>>) => void = () => undefined;
  server.loadWithheld.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { ids, mayLook } = follow();
  mayLook.value = false;
  await nextTick();

  answer({ parts: [part('late')], people: [] });
  await nextTick();

  expect(ids()).toEqual([]);
});

it('with a failed request should keep what is there and say so', async () => {
  const { ids, turn } = follow();
  await vi.waitFor(() => {
    expect(ids()).toEqual(['first']);
  });
  const error = new Error('offline');
  server.loadWithheld.mockRejectedValue(error);

  turn.value += 1;

  await vi.waitFor(() => {
    expect(failed).toHaveBeenCalledWith(error);
  });
  expect(ids()).toEqual(['first']);
});
