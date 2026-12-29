<script setup lang="ts">
import type { LinkRight } from '@zukumi/model/service';
import type { LinkChoice } from './links';

/** What a link allows, for how long, and what comes after that. */
const { rights, longestDays, isWrong } = defineProps<{
  rights: readonly LinkRight[];
  longestDays: number;
  /** Somebody has tried to go on with days that are not possible. */
  isWrong: boolean;
}>();
const choice = defineModel<LinkChoice>({ required: true });
const text = useText();

const rightItems = computed(() =>
  rights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const afterwardsItems = computed(() =>
  (['view', 'none'] as const).map((value) => ({
    value,
    label: text(`links.afterwards.${value}`),
  })),
);

function choose(change: Partial<LinkChoice>): void {
  choice.value = { ...choice.value, ...change };
}
</script>

<template>
  <UFormField :label="text('links.right')" class="min-w-36 flex-1">
    <USelect
      :model-value="choice.right"
      :items="rightItems"
      class="w-full"
      @update:model-value="choose({ right: $event })"
    />
  </UFormField>
  <UFormField
    :label="text('links.validDays')"
    :error="isWrong ? text('links.daysOutOfRange', { max: longestDays }) : false"
    class="min-w-28 flex-1"
  >
    <UInput
      :model-value="choice.days"
      :model-modifiers="{ number: true }"
      type="number"
      inputmode="numeric"
      min="1"
      :max="longestDays"
      required
      class="w-full"
      @update:model-value="choose({ days: $event })"
    />
  </UFormField>
  <UFormField
    v-if="choice.right !== 'view'"
    :label="text('links.afterwards.label')"
    class="min-w-32 flex-1"
  >
    <USelect
      :model-value="choice.afterwards"
      :items="afterwardsItems"
      class="w-full"
      @update:model-value="choose({ afterwards: $event })"
    />
  </UFormField>
</template>
