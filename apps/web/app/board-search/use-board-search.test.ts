import type { BoardObject, DocumentView, Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { loadEngineParts } from '../board/engine-parts';
import { boardObject, FakeEngine } from '../board/test-support';
import { useBoardSearch } from './use-board-search';

vi.mock(import('../board/engine-parts'));

const objects = new Map<Id, BoardObject>();
const view: DocumentView = {
  get size() {
    return objects.size;
  },
  get: (id) => objects.get(id),
  ids: () => objects.keys(),
};

let engine: FakeEngine;
let revision: ReturnType<typeof shallowRef<number>>;
let scope: EffectScope;
let search: ReturnType<typeof useBoardSearch>;

beforeEach(async () => {
  vi.useFakeTimers();
  objects.clear();
  put('first', 'Kasse öffnen');
  put('second', 'Zur Kasse, dann die Kasse schließen');
  put('third', 'Leim');
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  // Not in the order in which the objects came.
  engine.readingOrder.mockReturnValue(['second', 'third', 'first', 'fourth']);
  revision = shallowRef(0);
  scope = effectScope();
  const found = scope.run(() =>
    useBoardSearch({
      board: () => ({ engine, session: { view } }),
      revision: () => revision.value,
      askAgain: () => Promise.resolve(),
    }),
  );
  if (found === undefined) throw new Error('The scope has ended.');
  search = found;
  search.open();
  await vi.dynamicImportSettled();
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

function put(id: Id, text: string): void {
  objects.set(id, boardObject('note', {}, { id, text }));
}

function type(text: string): void {
  search.change({ text });
  vi.advanceTimersByTime(100);
}

async function othersChange(change: () => void): Promise<void> {
  change();
  revision.value = (revision.value ?? 0) + 1;
  await nextTick();
  vi.advanceTimersByTime(100);
}

const inView = () => {
  const hit = search.hits.value[search.current.value];
  return hit === undefined ? null : [hit.object, hit.place?.start];
};

it('SVE-01 AK2: with a word typed should show the first hit in reading order', () => {
  type('kasse');

  expect(search.hits.value.map(({ object }) => object)).toEqual(['second', 'second', 'first']);
  expect(inView()).toEqual(['second', 4]);
  expect(engine.highlight).toHaveBeenLastCalledWith(search.hits.value, 0);
  expect(engine.camera.showHit).toHaveBeenCalledExactlyOnceWith(search.hits.value[0]);
});

it('Q-08: with a word typed before the engine can show every object should wait for them', async () => {
  const parts = Promise.withResolvers<undefined>();
  vi.mocked(loadEngineParts).mockReturnValueOnce(parts.promise);
  const early = scope.run(() =>
    useBoardSearch({
      board: () => ({ engine, session: { view } }),
      revision: () => 0,
      askAgain: () => Promise.resolve(),
    }),
  );
  early?.open();
  early?.change({ text: 'kasse' });
  await vi.advanceTimersByTimeAsync(100);
  const before = early?.hits.value.length;

  parts.resolve(undefined);
  await vi.advanceTimersByTimeAsync(100);

  expect(before).toBe(0);
  expect(early?.hits.value).toHaveLength(3);
});

it('SVE-01 AK2: with steps forth and back should go around at both ends', () => {
  type('kasse');
  const seen: unknown[] = [];

  for (const by of [1, 1, 1, -1] as const) {
    search.step(by);
    seen.push(inView());
  }

  expect(seen).toEqual([
    ['second', 20],
    ['first', 0],
    ['second', 4],
    ['first', 0],
  ]);
});

it('SVE-01 AK2: with a step right after typing should show the first hit instead of leaving it out', () => {
  search.change({ text: 'kasse' });

  search.step(1);

  expect(inView()).toEqual(['second', 4]);
});

it('SVE-01 AK2: with the word typed on should stay at the hit in view', () => {
  type('kass');
  search.step(1);

  type('kasse');

  expect(inView()).toEqual(['second', 20]);
});

it('with nothing found should frame nothing and say so', () => {
  type('kasse');

  type('kassel');

  expect(search.hits.value).toEqual([]);
  expect(search.current.value).toBe(-1);
  expect(engine.highlight).toHaveBeenLastCalledWith([], -1);
});

it('SVE-01 AK2: with others changing the board should find anew without moving the view', async () => {
  type('kasse');
  search.step(1);
  search.step(1);
  engine.camera.showHit.mockClear();

  await othersChange(() => {
    put('fourth', 'Kasse');
    put('second', 'Nichts');
  });

  expect(search.hits.value.map(({ object }) => object)).toEqual(['first', 'fourth']);
  expect(inView()).toEqual(['first', 0]);
  expect(engine.camera.showHit).not.toHaveBeenCalled();
});

it('with the hit in view deleted should go on with the one that takes its place', async () => {
  type('kasse');
  await othersChange(() => {
    put('fourth', 'Kasse');
  });
  search.step(1);
  search.step(1);

  await othersChange(() => {
    objects.delete('first');
  });

  expect(inView()).toEqual(['fourth', 0]);
});

it('SVE-01 AK4: with a filter but no word should find whole objects', () => {
  objects.set('third', boardObject('note', { color: 'mint' }, { id: 'third' }));

  search.change({ colors: ['mint'] });
  vi.advanceTimersByTime(100);

  expect(search.hits.value).toEqual([{ object: 'third', place: null }]);
});

it('SVE-01 AK4: with a new object on the board should offer to filter by it', async () => {
  expect(search.choices.value.kinds).toEqual(['note']);

  await othersChange(() => {
    objects.set('fourth', boardObject('shape', {}, { id: 'fourth' }));
  });

  expect(search.choices.value.kinds).toEqual(['note', 'shape']);
});

it('SVE-01 AK5: with all hits chosen should select every object once and end the search', () => {
  type('kasse');

  search.selectAll();

  expect(engine.select).toHaveBeenCalledExactlyOnceWith(['second', 'first']);
  expect(engine.highlight).toHaveBeenLastCalledWith([], -1);
  expect(engine.focus).toHaveBeenCalled();
  expect(search.isOpen.value).toBe(false);
});

it('with the search closed should select what was found last', () => {
  type('kasse');
  search.step(-1);

  search.close();

  expect(engine.select).toHaveBeenCalledExactlyOnceWith(['first']);
});

it('with the search opened again should find the same word again', () => {
  type('kasse');
  search.close();

  search.open();
  vi.advanceTimersByTime(100);

  expect(search.query.value.text).toBe('kasse');
  expect(search.hits.value).toHaveLength(3);
});

it('with the search closed and nothing found should leave the selection alone', () => {
  search.close();

  expect(engine.select).not.toHaveBeenCalled();
});

it('with changes while the search is closed should do nothing', async () => {
  search.close();
  engine.highlight.mockClear();

  await othersChange(() => {
    put('fourth', 'Kasse');
  });

  expect(engine.highlight).not.toHaveBeenCalled();
});
