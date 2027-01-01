import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowRef, watch } from 'vue';
import { useBoardSearchPanel } from './searching';

type Core = Parameters<typeof useBoardSearchPanel>[0];

beforeEach(() => {
  vi.stubGlobal('watch', watch);
  vi.stubGlobal('nextTick', nextTick);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('PER-02 AK2: with the search open behind the plus should show it before it takes the focus', async () => {
  const calls: string[] = [];
  const core: Core = {
    models: { isSearchOpen: shallowRef(true) },
    writing: { writing: { end: vi.fn<() => void>() } },
    inserting: { inserting: { list: shallowRef(null), closeList: vi.fn<() => void>() } },
    arranging: { arranging: { mode: shallowRef(null), close: vi.fn<() => void>() } },
    offers: {
      leaveOffers: () => {
        calls.push('leave the plus');
        void Promise.resolve().then(() => calls.push('shown'));
      },
    },
    search: {
      boardSearch: shallowRef({
        focus: () => {
          calls.push('focus');
        },
        close: vi.fn<() => void>(),
      }),
    },
  };

  useBoardSearchPanel(core).openSearch();
  await nextTick();
  await nextTick();

  expect(calls).toEqual(['leave the plus', 'shown', 'focus']);
});
