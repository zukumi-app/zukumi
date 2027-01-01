<script setup lang="ts" generic="Value extends string">
import AppIcon from '~/look/AppIcon.vue';
import type { IconName } from '~/look/icons';
import { vTip } from '~/look/tip';

/** Names below each other, for choices that no picture tells apart. Only screen readers get the title. */
withDefaults(
  defineProps<{
    label: string;
    items: readonly {
      readonly value: Value;
      readonly label: string;
      readonly icon?: IconName;
      /** What the value leads to. Shows beside the list. */
      readonly hint?: string;
      /** What it stands for right now, behind its name. */
      readonly now?: string | undefined;
    }[];
    chosen?: Value | undefined;
  }>(),
  { chosen: undefined },
);
const emit = defineEmits<{ choose: [value: Value] }>();
</script>

<template>
  <div role="group" :aria-label="label" class="flex w-max max-w-full flex-col">
    <button
      v-for="item in items"
      :key="item.value"
      v-tip="item.hint === undefined ? null : { text: item.hint, side: 'right' }"
      type="button"
      :aria-label="item.label"
      :aria-description="item.hint ?? item.now"
      :aria-pressed="item.value === chosen"
      class="flex min-h-7 w-full items-center gap-2 rounded-sm px-2 text-start text-small hover:bg-hover aria-pressed:bg-active aria-pressed:text-on-active pointer-coarse:min-h-11"
      @click="emit('choose', item.value)"
    >
      <AppIcon v-if="item.icon" :name="item.icon" />
      <span class="min-w-0 flex-1">
        {{ item.label }}
        <span v-if="item.now" class="ps-1 text-tiny">{{ item.now }}</span>
      </span>
      <AppIcon name="check" :class="{ invisible: item.value !== chosen }" />
    </button>
  </div>
</template>
