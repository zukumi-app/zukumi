<script setup lang="ts">
import type { PersonRef } from '@zukumi/model/service';
import DialogFrame from '~/look/DialogFrame.vue';
import { usePersonName } from '~/people/use-person-name';
import type { EndingConcern } from './agenda';

/** Says what else ends with the agenda, and what goes on. */
const { concerns, presenter } = defineProps<{
  concerns: readonly EndingConcern[];
  presenter: PersonRef | null;
}>();
const emit = defineEmits<{ confirm: []; close: [] }>();
const text = useText();
const personName = usePersonName();

/** The harmless answer comes first, so that Enter alone ends nothing. */
const vFocus = {
  mounted: (button: HTMLElement) => {
    button.focus();
  },
};
</script>

<template>
  <DialogFrame :title="text('agenda.ending.title')" @close="emit('close')">
    <template #description>
      <span v-for="concern in concerns" :key="concern" class="block">
        {{ text(`agenda.ending.${concern}`) }}
      </span>
      <span v-if="presenter" class="block">
        {{ text('presentation.by', { name: personName(presenter) }) }}
      </span>
    </template>
    <div class="flex flex-wrap gap-2">
      <UButton
        v-focus
        color="neutral"
        variant="outline"
        :label="text('common.cancel')"
        @click="emit('close')"
      />
      <UButton :label="text('agenda.end')" @click="emit('confirm')" />
    </div>
  </DialogFrame>
</template>
