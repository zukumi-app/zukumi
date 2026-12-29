<script setup lang="ts">
import { textFontSizes } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';

withDefaults(defineProps<{ chosen?: number | undefined }>(), { chosen: undefined });
const emit = defineEmits<{ choose: [value: number] }>();
const text = useText();

const names = ['small', 'medium', 'large', 'largest'] as const;
const sizes = textFontSizes.map((value, index) => ({ value, name: names[index] ?? 'medium' }));
const iconScales = [0.65, 0.8, 1, 1.2];
</script>

<template>
  <div role="group" :aria-label="text('text.size')" class="flex shrink-0 gap-1">
    <BarButton
      v-for="({ value, name }, index) in sizes"
      :key="value"
      :label="text(`text.${name}`)"
      :pressed="value === chosen"
      @click="emit('choose', value)"
    >
      <AppIcon name="text" :style="{ scale: iconScales[index] }" />
    </BarButton>
  </div>
</template>
