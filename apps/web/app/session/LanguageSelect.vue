<script setup lang="ts">
import type { Language } from '@zukumi/model';
import { languages, sourceLanguage } from '~~/i18n/languages';

const emit = defineEmits<{ choose: [language: Language] }>();
const { locale } = useI18n();
const text = useText();

const chosen = computed<string>(() => locale.value);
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
  <UFormField
    :label="text('language.label')"
    v-bind="chosen === sourceLanguage ? {} : { description: text('language.unread') }"
  >
    <USelect :model-value="chosen" :items="items" class="w-full" @update:model-value="choose" />
  </UFormField>
</template>
