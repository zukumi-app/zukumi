<script setup lang="ts">
import { figureLook, type Id, type PersonColor } from '@zukumi/model';
import { currentMe } from '~/session/session';
import { useComingIntoView } from './coming-into-view';
import { isPictureKnown, personPicture } from './person-pictures';

/**
 * Picture of a person, or a folded paper figure without one. The name stands next to it, so it is hidden
 * from readers.
 */
const {
  id,
  color,
  picture = null,
  source = null,
} = defineProps<{
  id: Id;
  color: PersonColor;
  picture?: Id | null | undefined;
  /** Address of a picture that needs no session, in place of the other one. */
  source?: string | null;
}>();

const clip = useId();
const frame = useTemplateRef<SVGSVGElement>('frame');
// Lists can hold hundreds of people, so only pictures that come into view are loaded.
const isNear = useComingIntoView(computed(() => (picture === null ? null : frame.value)));
const address = computed(() => {
  if (source !== null) return source;
  // Guests of a link may not load pictures.
  if (picture === null || currentMe.value?.board !== null) return null;
  return isNear.value || isPictureKnown(id, picture) ? personPicture(id, picture).value : null;
});

const look = computed(() => figureLook(id));
const outlines = {
  cape: 'M24 20 43 54H5z',
  coat: 'M17 24h14l9 30H8z',
  robe: 'M24 20c8 2 13 8 14 34H10c1-26 6-32 14-34z',
} as const;
const folds = {
  cape: 'M24 20 43 54H24z',
  coat: 'M24 24h7l9 30H24z',
  robe: 'M24 20c8 2 13 8 14 34H24z',
} as const;
</script>

<template>
  <svg
    ref="frame"
    viewBox="4 0 40 54"
    aria-hidden="true"
    class="shrink-0"
    :data-photo="address ? '' : null"
    :style="{ '--figure': `var(--zk-color-person-${color})` }"
  >
    <template v-if="address">
      <clipPath :id="clip"><circle cx="24" cy="27" r="18" /></clipPath>
      <image :href="address" x="6" y="9" width="36" height="36" :clip-path="`url(#${clip})`" />
      <circle cx="24" cy="27" r="18.5" class="fill-none stroke-(--figure)" stroke-width="3" />
    </template>
    <template v-else>
      <g class="stroke-transparent dark:stroke-ink" stroke-width="1">
        <path :d="outlines[look.coat]" class="fill-(--figure)" />
        <path :d="folds[look.coat]" class="fill-note-ink stroke-none opacity-20" />
      </g>
      <circle cx="24" cy="17" r="9.5" class="fill-note-sand" />
      <g class="fill-note-ink">
        <circle cx="20.8" cy="18" r="1.1" />
        <circle cx="27.2" cy="18" r="1.1" />
      </g>
      <g class="fill-(--figure) stroke-note-sand" stroke-width="0.8">
        <path v-if="look.hat === 'brim'" d="M11 12.5h26l-4.5-3L31 3H17l-1.5 6.5z" />
        <path v-else-if="look.hat === 'beret'" d="M13 12C10 4 34-1 37 9c-7 4-17 4-24 3z" />
        <path v-else-if="look.hat === 'knitted'" d="M14 13.5a10 10.5 0 0 1 20 0z" />
        <path v-else-if="look.hat === 'paper'" d="M10.5 13 24 1l13.5 12z" />
        <path
          v-else
          d="M14.5 13.5a9.5 9 0 0 1 19 0c-6-4-13-4-19 0zM19.5 4a4.5 3.5 0 0 1 9 0 4.5 3.5 0 0 1-9 0z"
        />
      </g>
    </template>
  </svg>
</template>
