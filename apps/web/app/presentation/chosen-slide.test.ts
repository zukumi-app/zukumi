import type { Id } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import { useChosenSlide, type ChosenSlide } from './chosen-slide';
import type { Slide } from './slides';

const [a, b, c]: [Slide, Slide, Slide] = [
  { id: 'a', name: 'Welcome' },
  { id: 'b', name: 'Ideas' },
  { id: 'c', name: 'End' },
];
const slides = shallowRef<readonly Slide[]>([]);
const shown = shallowRef<Id | null>(null);
let scope = effectScope();

beforeEach(() => {
  slides.value = [a, b, c];
  shown.value = null;
  scope = effectScope();
  return () => {
    scope.stop();
  };
});

function open(first: string | null = null): ChosenSlide {
  const chosen = scope.run(() =>
    useChosenSlide({ slides: () => slides.value, shown: () => shown.value, first }),
  );
  if (chosen === undefined) throw new Error('The scope has ended');
  return chosen;
}

it('WRK-11 AK2: with another frame moved to the front should stay with the same slide', async () => {
  const { slide, index } = open();

  slides.value = [b, a, c];
  await nextTick();

  expect([slide.value, index.value]).toEqual([a, 1]);
});

it.each([
  ['prepared', null],
  ['presented', 'b'],
])(
  'WRK-11 AK2: with the slide deleted that is %s should show no other one but lead to both beside it',
  async (_how, presented) => {
    shown.value = presented;
    const { slide, previous, following, choose } = open();
    choose(b);
    await nextTick();

    slides.value = [a, c];
    await nextTick();

    expect(slide.value).toBeNull();
    expect([previous.value, following.value]).toEqual([a, c]);
  },
);

it.each([
  ['a slide of the board', 'b', b],
  ['a slide that is gone', 'x', a],
  ['none', '', a],
])(
  'WRK-11 AK2: with %s named by the address should begin there',
  async (_what, first, expected) => {
    slides.value = [];
    const { slide } = open(first);

    slides.value = [a, b, c];
    await nextTick();

    expect(slide.value).toEqual(expected);
  },
);

it('WRK-11 AK2: with the first and the last slide should lead no further', () => {
  const { previous, following, choose } = open();
  expect(previous.value).toBeUndefined();

  choose(c);

  expect(following.value).toBeUndefined();
});
