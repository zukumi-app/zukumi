import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef } from 'vue';

interface Entry {
  readonly target: Element;
  readonly isIntersecting: boolean;
}

const created = vi.fn<() => void>();
const watched = new Set<Element>();
let report: (entries: readonly Entry[]) => void;

beforeEach(() => {
  // One observer lasts as long as the page.
  vi.resetModules();
  created.mockClear();
  watched.clear();
  vi.stubGlobal('Element', EventTarget);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(told: typeof report) {
        created();
        report = told;
      }
      observe(element: Element): void {
        watched.add(element);
      }
      unobserve(element: Element): void {
        watched.delete(element);
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setUp(elements: readonly (Element | null)[]) {
  const { useComingIntoView } = await import('./coming-into-view');
  const scope = effectScope();
  const all = scope.run(() => elements.map((element) => useComingIntoView(shallowRef(element))));
  return { scope, cameOf: () => all?.map(({ value }) => value) };
}

it('ZUG-01: with an element out of view should wait until it comes near', async () => {
  const target = new Element();
  const { cameOf } = await setUp([target]);

  report([{ target, isIntersecting: false }]);
  const before = cameOf();
  report([{ target, isIntersecting: true }]);
  report([{ target, isIntersecting: false }]);

  expect([before, cameOf()]).toEqual([[false], [true]]);
  expect(watched.size).toBe(0);
});

it('ZUG-01: with many elements should watch them together and tell only those that came near', async () => {
  const elements = Array.from({ length: 1_000 }, () => new Element());
  const { cameOf } = await setUp(elements);

  report(elements.slice(0, 2).map((target) => ({ target, isIntersecting: true })));

  expect(created).toHaveBeenCalledOnce();
  expect(cameOf()?.filter((hasCome) => hasCome)).toHaveLength(2);
  expect(watched.size).toBe(998);
});

it('ZUG-01: with nothing to wait for should watch nothing', async () => {
  await setUp([null, null]);

  expect(created).not.toHaveBeenCalled();
});

it('ZUG-01: with an element gone before it came near should watch it no longer', async () => {
  const { scope } = await setUp([new Element()]);
  const before = watched.size;

  scope.stop();

  expect([before, watched.size]).toEqual([1, 0]);
});
