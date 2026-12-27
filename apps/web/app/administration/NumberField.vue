<script setup lang="ts">
import { boundsOf, type NumberSetting } from './settings-draft';

/** A whole number within the limits of the setting. */
const { setting, isInvalid } = defineProps<{ setting: NumberSetting; isInvalid: boolean }>();
const entered = defineModel<string>({ required: true });

const text = useText();
const formats = useFormats();

const range = computed(() => {
  const { min, max } = boundsOf(setting);
  const { format } = new Intl.NumberFormat(formats.value);
  return text('administration.settings.range', { min: format(min), max: format(max) });
});
</script>

<template>
  <UFormField
    :label="text(`administration.settings.${setting}.label`)"
    :description="text(`administration.settings.${setting}.hint`)"
    :error="isInvalid && range"
  >
    <UInput v-model="entered" inputmode="numeric" class="w-32" />
  </UFormField>
</template>
