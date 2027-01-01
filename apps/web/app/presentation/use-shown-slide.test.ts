import type { Id } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { effectScope, shallowRef, type EffectScope, type Ref } from 'vue';
import { useShownSlide } from './use-shown-slide';

const wanted = shallowRef<Id | null>(null);
const isBusy = shallowRef(false);
let scope: EffectScope;

beforeEach(() => {
  wanted.value = 'a';
  isBusy.value = false;
  scope = effectScope();
  return () => {
    scope.stop();
  };
});

function open(): Readonly<Ref<Id | null>> {
  const shown = scope.run(() =>
    useShownSlide(
      () => wanted.value,
      () => isBusy.value,
    ),
  );
  if (shown === undefined) throw new Error('The scope has ended');
  return shown;
}

it('WRK-11 AK3: with the next slide while somebody writes should wait for the end of it', () => {
  const shown = open();
  isBusy.value = true;

  wanted.value = 'b';
  const whileWriting = shown.value;
  isBusy.value = false;

  expect([whileWriting, shown.value]).toEqual(['a', 'b']);
});

it('WRK-11 AK1: with the first slide while somebody writes should show it at once', () => {
  wanted.value = null;
  const shown = open();
  isBusy.value = true;

  wanted.value = 'a';

  expect(shown.value).toBe('a');
});

it('WRK-11 AK1: with the next slide while nobody writes should show it at once', () => {
  const shown = open();

  wanted.value = 'b';

  expect(shown.value).toBe('b');
});

it('WRK-11 AK4: with the end while somebody writes should show the whole board', () => {
  const shown = open();
  isBusy.value = true;

  wanted.value = null;

  expect(shown.value).toBeNull();
});
