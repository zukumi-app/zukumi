<script setup lang="ts">
import BarButton from '~/look/BarButton.vue';
import ResetButton from './ResetButton.vue';
import { listedSizes, type LargestListed } from './text-sizes';
import TextSizeField from './TextSizeField.vue';
import { useFreeChoice } from './use-free-choice';

/** One size up or down or any number, below that the usual ones, and the way back. */
const { chosen, shown, usual, most, largest, hasSteps } = defineProps<{
  chosen: number | null | undefined;
  /** How large the text really is, `undefined` for several. */
  shown: number | undefined;
  usual: number | null;
  most: number;
  largest: LargestListed;
  /** One size up or down stands here for want of a bar. */
  hasSteps?: boolean;
}>();
const emit = defineEmits<{
  choose: [fontSize: number];
  /** Goes back to the size of whatever the text belongs to. */
  follow: [];
  /** One from the list is a decision, while one of one's own may still need another try. */
  done: [];
}>();
const text = useText();
const isFree = useFreeChoice();

function decide(size: number | null): void {
  if (size === null) emit('follow');
  else emit('choose', size);
  emit('done');
}
</script>

<template>
  <div class="flex w-43 flex-col gap-1.5 pointer-coarse:w-47">
    <!-- Without the field nothing but the way back is left, which then stands below. -->
    <div class="flex items-start gap-1" :class="{ 'order-last': !isFree }">
      <TextSizeField
        v-if="isFree"
        class="min-w-0 flex-1"
        :chosen="chosen"
        :shown="shown"
        :most="most"
        :has-steps="hasSteps"
        @choose="emit('choose', $event)"
      />
      <ResetButton
        class="ms-auto"
        :effect="text('ownChoice.resetSize')"
        :is-usual="chosen === usual"
        @reset="decide(usual)"
      />
    </div>
    <div role="group" :aria-label="text('text.size')" class="grid grid-cols-4 gap-x-1 gap-y-0.5">
      <BarButton
        v-for="size in listedSizes(largest)"
        :key="size"
        is-quiet
        :class="{ 'bg-hover': size === usual }"
        :label="size === usual ? text('ownChoice.usual', { value: size }) : String(size)"
        :pressed="size === shown"
        @click="decide(size)"
      >
        <span class="text-label tabular-nums" aria-hidden="true">{{ size }}</span>
      </BarButton>
    </div>
  </div>
</template>
