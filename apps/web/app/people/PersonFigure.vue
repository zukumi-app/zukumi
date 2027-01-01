<script setup lang="ts">
import type { Id, PersonColor } from '@zukumi/model';
import { currentMe } from '~/session/session';
import { useComingIntoView } from './coming-into-view';
import { initialsOf } from './initials';
import { isPictureKnown, personPicture } from './person-pictures';

/**
 * A person as a circle: their picture, or their initials without one, in a ring of their colour unless
 * they are away. The name stands next to it, so it is hidden from readers.
 */
const {
  id,
  name,
  color,
  picture = null,
  source = null,
  isAway,
} = defineProps<{
  id: Id;
  /** `null` for somebody without one. */
  name: string | null;
  color: PersonColor;
  picture?: Id | null | undefined;
  /** Address of a picture that needs no session, in place of the other one. */
  source?: string | null;
  isAway?: boolean;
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
const initials = computed(() => initialsOf(name));
</script>

<template>
  <svg
    ref="frame"
    viewBox="0 0 36 36"
    aria-hidden="true"
    class="shrink-0"
    :style="{ '--figure': `var(--zk-color-person-${color})` }"
  >
    <g v-if="!isAway">
      <circle cx="18" cy="18" r="17.5" class="fill-(--figure) stroke-transparent dark:stroke-ink" />
      <circle cx="18" cy="18" r="16" class="fill-raised" />
    </g>
    <circle cx="18" cy="18" r="15" class="fill-note-sand" />
    <!-- Part of the picture and not of the text, or buttons would have to be called by them. -->
    <foreignObject x="3" y="3" width="30" height="30">
      <span
        :data-initials="initials"
        class="grid size-full place-items-center text-[11px] leading-none font-semibold text-note-ink forced-color-adjust-none before:content-[attr(data-initials)]"
      />
    </foreignObject>
    <template v-if="address">
      <clipPath :id="clip"><circle cx="18" cy="18" r="15" /></clipPath>
      <image :href="address" x="3" y="3" width="30" height="30" :clip-path="`url(#${clip})`" />
    </template>
  </svg>
</template>
