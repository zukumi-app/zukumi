import { expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { matchFocus } from './match-focus';

function matchesOf(isLoadingAtFirst: boolean) {
  const isLoading = shallowRef(isLoadingAtFirst);
  const focus = vi.fn(() => Promise.resolve());
  const matches = matchFocus(() => isLoading.value, focus);
  const load = async (isNow: boolean): Promise<void> => {
    isLoading.value = isNow;
    await nextTick();
  };
  return { matches, focus, load };
}

it('BRD-10 AK3: with a finished text should focus the matches once they are there', async () => {
  const { matches, focus, load } = matchesOf(false);
  await matches.leave(false);
  await load(true);
  const before = focus.mock.calls.length;

  await load(false);

  expect([before, focus.mock.calls.length]).toEqual([0, 1]);
});

it('BRD-10 AK3: with the first matches of the page still loading should wait for them', async () => {
  const { matches, focus, load } = matchesOf(true);
  await matches.leave(true);
  const before = focus.mock.calls.length;

  await load(false);

  expect([before, focus.mock.calls.length]).toEqual([0, 1]);
});

it('BRD-10 AK3: with somebody typing on while the matches load should leave the focus in the field', async () => {
  const { matches, focus, load } = matchesOf(false);
  await matches.leave(false);
  await load(true);
  matches.stay();

  await load(false);

  expect(focus).not.toHaveBeenCalled();
});

it('BRD-10 AK3: with the matches already there should focus them at once', async () => {
  const { matches, focus } = matchesOf(false);

  await matches.leave(true);

  expect(focus).toHaveBeenCalledOnce();
});
