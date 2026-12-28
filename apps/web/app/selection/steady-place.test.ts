import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, toValue, type EffectScope } from 'vue';
import type { BarPlace } from './bar-place';
import { useSteadyPlace } from './steady-place';

const above: BarPlace = { x: 10, y: 20, side: 'above' };
let page: EventTarget;
let scope: EffectScope;

/** A bar about an object, whose place a test can change. */
function setUp() {
  const [object, size, wanted] = [
    shallowRef('a'),
    shallowRef({ width: 300, height: 48 }),
    shallowRef(above),
  ];
  const find = vi.fn<(before: BarPlace['side'] | null) => BarPlace>(() => ({ ...wanted.value }));
  const place = scope.run(() =>
    useSteadyPlace(
      () => object.value,
      () => size.value,
      find,
    ),
  );
  if (place === undefined) throw new Error('The scope has ended');
  return { object, size, wanted, find, place };
}

beforeEach(() => {
  page = new EventTarget();
  scope = effectScope();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

it('with a pointer pressed should stand still until it is let go', () => {
  const { wanted, place } = setUp();
  const before = place.value;
  page.dispatchEvent(new Event('pointerdown'));

  wanted.value = { x: 10, y: 90, side: 'below' };

  expect(place.value).toBe(before);
  page.dispatchEvent(new Event('pointerup'));
  expect(place.value).toEqual(wanted.value);
});

it('with another object chosen by the press should go there at once', () => {
  const { object, wanted, place } = setUp();
  toValue(place);
  page.dispatchEvent(new Event('pointerdown'));

  object.value = 'b';
  wanted.value = { x: 500, y: 90, side: 'above' };

  expect(place.value).toEqual(wanted.value);
});

it('with new bounds that change nothing should keep the same value', () => {
  const { wanted, place } = setUp();
  const before = place.value;

  wanted.value = { ...above };

  // Whatever depends on the bar would otherwise be drawn anew with every picture.
  expect(place.value).toBe(before);
});

it('with the same object should say on which side the bar stands', () => {
  const { object, wanted, find, place } = setUp();
  toValue(place);
  wanted.value = { x: 10, y: 30, side: 'above' };
  toValue(place);
  object.value = 'b';

  toValue(place);

  expect(find.mock.calls.map(([before]) => before)).toEqual([null, 'above', null]);
});
