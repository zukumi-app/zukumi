<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';
import type { BoardObject, Id } from '@zukumi/model';
import { shortTextOr } from '~/announce/describe-change';

/** Connects two objects without dragging. */
const { objects, start } = defineProps<{
  objects: readonly BoardObject[];
  /** Where the connector begins, unless the person chooses another object. */
  start: Id | null;
}>();
const emit = defineEmits<{ connect: [from: Id, to: Id]; close: [] }>();
const text = useText();

const from = shallowRef<Id | undefined>(start ?? objects[0]?.id);
const to = shallowRef<Id | undefined>(objects.find(({ id }) => id !== from.value)?.id);
const items = computed(() =>
  objects.map((object) => ({
    value: object.id,
    label: text('move.object', {
      kind: text(`kind.${object.kind}`),
      text: shortTextOr(object, text('board.describe.empty')),
    }),
  })),
);
const isPossible = computed(
  () => from.value !== undefined && to.value !== undefined && from.value !== to.value,
);

function confirm(): void {
  if (!isPossible.value || from.value === undefined || to.value === undefined) return;
  emit('connect', from.value, to.value);
}
</script>

<template>
  <DialogFrame :title="text('commands.connect')" @close="emit('close')">
    <p v-if="objects.length < 2">{{ text('connector.none') }}</p>
    <form v-else class="flex flex-col gap-4" @submit.prevent="confirm">
      <UFormField :label="text('connector.from')">
        <USelectMenu
          v-bind="from === undefined ? {} : { modelValue: from }"
          value-key="value"
          :items="items"
          :search-input="{ placeholder: text('move.search') }"
          class="w-full"
          @update:model-value="from = $event"
        />
      </UFormField>
      <UFormField :label="text('connector.to')">
        <USelectMenu
          v-bind="to === undefined ? {} : { modelValue: to }"
          value-key="value"
          :items="items"
          :search-input="{ placeholder: text('move.search') }"
          class="w-full"
          @update:model-value="to = $event"
        />
      </UFormField>
      <div>
        <UButton type="submit" :disabled="!isPossible" :label="text('connector.connect')" />
      </div>
    </form>
  </DialogFrame>
</template>
