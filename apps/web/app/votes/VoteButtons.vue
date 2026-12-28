<script setup lang="ts">
import type { Rect } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { useRovingFocus } from '~/look/roving-focus';
import type { Size } from '~/selection/bar-place';
import type { Refusals } from './own-votes';
import { placeBelow } from './place';
import VoteCount from './VoteCount.vue';

/** Gives votes to the selected object and takes them back. */
const { bounds, canvas, obstacles, ownBar, given, refusals, hasMore } = defineProps<{
  bounds: Rect;
  canvas: Size;
  obstacles: readonly Rect[];
  /** The bar of the object, if it is there as well. */
  ownBar: Rect | null;
  given: number;
  refusals: Refusals;
  /** Everything else that can be done with the object is left out for now. */
  hasMore: boolean;
}>();
const emit = defineEmits<{ give: [change: 1 | -1]; more: [] }>();
const text = useText();

const bar = useTemplateRef<HTMLElement>('bar');
const roving = useRovingFocus(bar);
const size = shallowRef<Size>({ width: 0, height: 0 });
onMounted(() => {
  const { offsetWidth: width = 0, offsetHeight: height = 0 } = bar.value ?? {};
  size.value = { width, height };
});
const place = computed(() => placeBelow(bounds, size.value, canvas, { obstacles, ownBar }));
</script>

<template>
  <div
    ref="bar"
    role="toolbar"
    :aria-label="text('vote.title')"
    class="floating absolute top-0 left-0 flex items-center gap-1 p-1.5"
    :class="{ invisible: size.width === 0 }"
    :style="{ transform: `translate(${String(place.x)}px, ${String(place.y)}px)` }"
    data-area="selection"
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
  >
    <VoteCount :given="given" :refusals="refusals" @give="emit('give', $event)" />
    <BarButton v-if="hasMore" :label="text('selection.more')" @click="emit('more')">
      <AppIcon name="more" />
    </BarButton>
  </div>
</template>
