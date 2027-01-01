import { expect, it } from 'vitest';
import { effectScope, shallowRef } from 'vue';
import { useEarlyConfirmation } from './use-early-confirmation';

function open({ isConfirmedAtFirst = false } = {}) {
  const format = shallowRef('pdf');
  const frames = shallowRef(['one', 'two']);
  const hasFailed = shallowRef(false);
  const scope = effectScope();
  const early = scope.run(() =>
    useEarlyConfirmation(isConfirmedAtFirst, [format, frames], hasFailed),
  );
  if (early === undefined) throw new Error('The scope is active.');
  return { early, format, frames, hasFailed };
}

it('SVE-05 AK2: with nothing changed since should hold once', () => {
  const { early } = open();
  const before = early.take();

  early.confirm();

  expect([before, early.take(), early.take()]).toEqual([false, true, false]);
});

it('SVE-05 AK4: with an area drawn on the board should hold without another question', () => {
  const { early } = open({ isConfirmedAtFirst: true });

  expect(early.take()).toBe(true);
});

it('SVE-05 AK2: with another choice since should hold no more, even if it is taken back', () => {
  const { early, format, frames } = open();
  early.confirm();
  format.value = 'png';
  const afterFormat = early.take();
  early.confirm();
  frames.value = ['one'];
  frames.value = ['one', 'two'];

  expect([afterFormat, early.take()]).toEqual([false, false]);
});

it('SVE-05 AK2: with a failure since should hold no more, but say so at the button', () => {
  const { early, format, hasFailed } = open();
  early.confirm();

  hasFailed.value = true;
  format.value = 'png';
  hasFailed.value = false;

  expect([early.take(), early.hasAsked.value]).toEqual([false, true]);
});
