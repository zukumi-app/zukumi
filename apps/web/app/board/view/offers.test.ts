import type { Rect } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computed, effectScope, nextTick, shallowRef, watch, type EffectScope } from 'vue';
import { useBoardOffers } from './offers';

type Core = Parameters<typeof useBoardOffers>[0];

/** Stands for whatever the browser would make: an element, an empty place, somebody who watches. */
class FakePart {
  readonly x = 0;
  readonly y = 0;
  readonly width = 0;
  readonly height = 0;
  readonly observe = vi.fn<() => void>();
  readonly disconnect = vi.fn<() => void>();
}

let scope: EffectScope;

beforeEach(() => {
  scope = effectScope();
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('watch', watch);
  for (const name of ['ResizeObserver', 'DOMRect', 'HTMLElement']) vi.stubGlobal(name, FakePart);
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

function opened(offers: { menu?: 'blocks'; list?: string; isShapePickerOpen?: boolean }) {
  const menu = shallowRef<Core['inserting']['inserting']['menu']['value']>(offers.menu ?? null);
  const list = shallowRef(offers.list ?? null);
  const isShapePickerOpen = shallowRef(offers.isShapePickerOpen ?? false);
  const canvasSize = shallowRef<Rect>({ x: 0, y: 0, width: 800, height: 600 });
  const places = {
    offers: { x: 200, y: 400, width: 400, height: 100 },
    panel: { x: 500, y: 50, width: 300, height: 200 },
  };
  const elementAt = (place: () => Rect) =>
    shallowRef(Object.assign(new HTMLElement(), { getBoundingClientRect: place }));
  const core: Core = {
    inserting: {
      inserting: {
        menu,
        list,
        closeList: () => {
          list.value = null;
        },
      },
    },
    state: { isShapePickerOpen },
    tools: { chooseTool: vi.fn<Core['tools']['chooseTool']>() },
    models: {
      isSearchOpen: shallowRef(false),
      isFrameListOpen: shallowRef(false),
      isOutlineOpen: shallowRef(false),
    },
    elements: {
      toolbar: shallowRef(null),
      zoomBar: shallowRef(null),
      offers: elementAt(() => places.offers),
      panel: elementAt(() => places.panel),
      canvasSize,
      measure: vi.fn<() => void>(),
    },
    toolbar: { arrangement: { value: { toolbarSide: 'bottom' } } },
  };
  const part = scope.run(() => useBoardOffers(core));
  if (part === undefined) throw new Error('The scope has ended');
  return { ...part, menu, list, isShapePickerOpen, canvasSize, places };
}

it.each([
  ['the plus', { menu: 'blocks' }],
  ['the shapes', { isShapePickerOpen: true }],
] as const)(
  'BAR-04 AK3: with %s over the list should close the list only with the second Escape',
  (_name, offers) => {
    const { closeOffers, menu, isShapePickerOpen, list } = opened({ ...offers, list: 'Bread' });

    expect(closeOffers()).toBe(true);
    expect([menu.value, isShapePickerOpen.value, list.value]).toEqual([null, false, 'Bread']);

    expect(closeOffers()).toBe(true);
    expect(list.value).toBeNull();
  },
);

it('BAR-04 AK3: with nothing open should leave Escape to others', () => {
  expect(opened({}).closeOffers()).toBe(false);
});

it('PER-02 AK2: with a window that gets wider should show the panel beside the plus again', async () => {
  const { isPanelAway, canvasSize, places } = opened({ menu: 'blocks' });
  canvasSize.value = { ...canvasSize.value, width: 801 };
  await nextTick();
  expect(isPanelAway.value).toBe(true);

  places.panel = { ...places.panel, x: 1100 };
  canvasSize.value = { ...canvasSize.value, width: 1400 };
  await nextTick();

  expect(isPanelAway.value).toBe(false);
});
