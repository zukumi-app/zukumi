<script setup lang="ts">
import type { Language } from '@zukumi/model';
import { languages } from '~~/i18n/languages';

const emit = defineEmits<{ choose: [language: Language] }>();
const { locale } = useI18n();
const text = useText();

const items: { value: string; label: string }[] = languages.map(({ code, name }) => ({
  value: code,
  label: name,
}));

function choose(value: string): void {
  const language = languages.find(({ code }) => code === value);
  if (language !== undefined) emit('choose', language.code);
}
</script>

<template>
  <UFormField :label="text('language.label')">
    <USelect
      :model-value="locale as string"
      :items="items"
      class="w-full"
      @update:model-value="choose"
    />
  </UFormField>
</template>
