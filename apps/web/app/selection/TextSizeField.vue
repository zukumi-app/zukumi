<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { selectWhole } from './select-whole';
import { leastTextSize, mostTextSize, nextTextSize, textSizeFrom } from './text-sizes';

/** Any text size as a number. */
const {
  chosen,
  shown,
  most = mostTextSize,
  hasSteps,
} = defineProps<{
  /** `null` for one nobody has chosen. */
  chosen: number | null | undefined;
  /** How large the text really is, `undefined` for several. */
  shown: number | undefined;
  /** The largest that has any effect. */
  most?: number;
  /** A wide bar already has the buttons for one size up or down. */
  hasSteps?: boolean;
}>();
const emit = defineEmits<{ choose: [fontSize: number] }>();
const text = useText();

const problem = useId();
const typed = shallowRef('');
const isWrong = shallowRef(false);
watch(
  () => shown,
  (size) => {
    typed.value = size === undefined ? '' : String(size);
    isWrong.value = false;
  },
  { immediate: true },
);
const smaller = computed(() => nextTextSize(shown, -1, most));
const larger = computed(() => nextTextSize(shown, 1, most));

function take(): void {
  const size = textSizeFrom(typed.value, most);
  isWrong.value = size === null && typed.value.trim() !== '';
  if (size !== null && size !== chosen) emit('choose', size);
}

function step(size: number | null): void {
  if (size !== null) emit('choose', size);
}

function onArrow({ shiftKey }: KeyboardEvent, by: 1 | -1): void {
  step(nextTextSize(shown, shiftKey ? by * 10 : by, most));
}
</script>

<template>
  <div class="flex flex-col gap-1" @pointerdown.stop @mousedown.stop>
    <div class="flex items-center gap-1" @click="selectWhole">
      <BarButton
        is-quiet
        :class="{ 'hidden max-sm:grid pointer-coarse:grid': !hasSteps }"
        :label="text('ownChoice.smaller')"
        :disabled="smaller === null"
        @click="step(smaller)"
      >
        <AppIcon name="minus" />
      </BarButton>
      <UInput
        v-model="typed"
        class="min-w-0 flex-1"
        :ui="{ base: 'h-7 px-1 py-0 text-center text-label tabular-nums' }"
        inputmode="numeric"
        autocomplete="off"
        :aria-label="text('ownChoice.size')"
        placeholder="–"
        :aria-invalid="isWrong"
        :aria-describedby="isWrong ? problem : undefined"
        @focus="selectWhole"
        @change="take"
        @keydown.enter.prevent="take"
        @keydown.up.prevent="onArrow($event, 1)"
        @keydown.down.prevent="onArrow($event, -1)"
      />
      <BarButton
        is-quiet
        :class="{ 'hidden max-sm:grid pointer-coarse:grid': !hasSteps }"
        :label="text('ownChoice.larger')"
        :disabled="larger === null"
        @click="step(larger)"
      >
        <AppIcon name="add" />
      </BarButton>
    </div>
    <p v-if="isWrong" :id="problem" role="alert" class="text-small text-danger">
      {{ text('ownChoice.wrongSize', { least: leastTextSize, most }) }}
    </p>
  </div>
</template>
