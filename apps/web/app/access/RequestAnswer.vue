<script setup lang="ts">
import type { LinkRight, PersonRef } from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';

/** Decides about a request for access: how much, or nothing. */
const { person, usual = 'view' } = defineProps<{
  person: PersonRef;
  /** What is offered at first. */
  usual?: LinkRight;
}>();
const emit = defineEmits<{ answer: [right: LinkRight | null] }>();

const text = useText();
const personName = usePersonName();
const chosen = shallowRef<LinkRight | null>(null);
const right = computed(() => chosen.value ?? usual);
const items = computed(() =>
  (['edit', 'comment', 'view'] as const).map((value) => ({
    value,
    label: text(`share.rights.${value}`),
  })),
);
</script>

<template>
  <div class="flex w-full flex-wrap gap-2">
    <USelect
      :model-value="right"
      :items="items"
      :aria-label="text('share.right', { name: personName(person) })"
      class="min-w-0 flex-1 max-sm:basis-full"
      @update:model-value="chosen = $event"
    />
    <UButton :label="text('share.allow')" @click="emit('answer', right)" />
    <UButton
      color="neutral"
      variant="outline"
      :label="text('share.decline')"
      @click="emit('answer', null)"
    />
  </div>
</template>
