<script setup lang="ts">
import type { SizeStep } from './properties';
import { sizeSteps } from './changing-properties';
import BarButton from '~/look/BarButton.vue';

withDefaults(defineProps<{ chosen?: SizeStep | undefined }>(), { chosen: undefined });
const emit = defineEmits<{ choose: [value: SizeStep] }>();
const text = useText();

const names = { S: 'small', M: 'medium', L: 'large' } as const;
</script>

<template>
  <div role="group" :aria-label="text('note.size')" class="flex shrink-0 gap-1">
    <BarButton
      v-for="step in sizeSteps"
      :key="step"
      :label="text(`note.${names[step]}`)"
      :pressed="step === chosen"
      @click="emit('choose', step)"
    >
      <span class="text-label" aria-hidden="true">{{ step }}</span>
    </BarButton>
  </div>
</template>
