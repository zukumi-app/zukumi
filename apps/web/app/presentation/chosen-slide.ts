import type { Id } from '@zukumi/model';
import { computed, shallowRef, watch, type Ref } from 'vue';
import { slideAfter, type Slide } from './slides';

interface ChoicePorts {
  slides: () => readonly Slide[];
  /** The slide everybody is at, `null` while nobody presents. */
  shown: () => Id | null;
  /** The one to begin with, if it is there. */
  first: string | null;
}

export interface ChosenSlide {
  /** `null` if it has been deleted. */
  readonly slide: Readonly<Ref<Slide | null>>;
  readonly index: Readonly<Ref<number>>;
  readonly previous: Readonly<Ref<Slide | undefined>>;
  readonly following: Readonly<Ref<Slide | undefined>>;
  choose: (slide: Slide) => void;
}

/** The slide whose notes are open. It only changes if somebody turns the page. */
export function useChosenSlide({ slides, shown, first }: ChoicePorts): ChosenSlide {
  const chosen = shallowRef<Id | null>(null);
  watch(
    slides,
    (all) => {
      chosen.value ??= (all.find(({ id }) => id === first) ?? all[0])?.id ?? null;
    },
    { immediate: true },
  );
  const current = computed(() => shown() ?? chosen.value);
  const index = computed(() => slides().findIndex(({ id }) => id === current.value));
  const lastPlace = shallowRef(0);
  watch(
    index,
    (place) => {
      if (place !== -1) lastPlace.value = place;
    },
    { immediate: true },
  );
  const beside = (step: 1 | -1): Slide | undefined =>
    slideAfter(slides(), current.value, step, lastPlace.value);
  return {
    slide: computed(() => slides()[index.value] ?? null),
    index,
    previous: computed(() => beside(-1)),
    following: computed(() => beside(1)),
    choose: ({ id }) => {
      chosen.value = id;
    },
  };
}
