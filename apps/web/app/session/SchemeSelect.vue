<script setup lang="ts">
import type { Preferences } from '@zukumi/model/service';

type Scheme = Preferences['colorScheme'];

const emit = defineEmits<{ choose: [scheme: Scheme] }>();
const colorMode = useColorMode();
const text = useText();

const items = computed(() =>
  (['system', 'light', 'dark'] as const).map((value) => ({
    value,
    label: text(`scheme.${value}`),
  })),
);
</script>

<template>
  <UFormField :label="text('scheme.label')">
    <USelect
      :model-value="colorMode.preference as Scheme"
      :items="items"
      class="w-full"
      @update:model-value="emit('choose', $event)"
    />
  </UFormField>
</template>
