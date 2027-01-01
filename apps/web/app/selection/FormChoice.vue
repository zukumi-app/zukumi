<script setup lang="ts">
import type { ObjectOf } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import { isPluginOn } from '~/session/plugins';
import BarPopover from './BarPopover.vue';
import ChoiceList from './ChoiceList.vue';
import { sharedValue } from './properties';
import { formsFor, type DocumentForm } from './text-forms';

/** How documents show their words. A text field has no such choice. */
const { texts, side = 'top' } = defineProps<{
  texts: readonly ObjectOf<'text'>[];
  side?: 'top' | 'bottom';
}>();
const emit = defineEmits<{ choose: [form: DocumentForm] }>();
const text = useText();

const names = { text: 'text.plain', markdown: 'text.markdown', code: 'text.code' } as const;
const chosen = computed(() => sharedValue(texts, 'readAs'));
const items = computed(() =>
  formsFor(texts, isPluginOn).map((form) => ({
    value: form,
    icon: form,
    label: text(names[form]),
    hint: text(`text.formHints.${form}`),
  })),
);
const now = computed(() => items.value.find(({ value }) => value === chosen.value));
/** Begins like the title of the list and ends with what the button shows. */
const label = computed(() =>
  now.value === undefined ? text('text.form') : text('text.formNow', { form: now.value.label }),
);

function choose(form: DocumentForm): void {
  if (form !== chosen.value) emit('choose', form);
}
</script>

<template>
  <BarPopover v-if="items.length > 0" :side="side" :label="label">
    <template #button>
      <span class="flex items-center gap-1.5 text-small whitespace-nowrap">
        <AppIcon v-if="now" :name="now.icon" />
        {{ now?.label ?? text('text.form') }}
        <!-- A phone needs the room for the button beside. -->
        <AppIcon name="chevron" class="max-sm:hidden" />
      </span>
    </template>
    <template #default="{ close }">
      <ChoiceList
        :label="text('text.form')"
        :items="items"
        :chosen="now?.value"
        @choose="(form) => (choose(form), close())"
      />
    </template>
  </BarPopover>
</template>
