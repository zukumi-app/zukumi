<script setup lang="ts" generic="Value extends string | number">
import BarButton from '~/look/BarButton.vue';

/** A few values side by side under their name. Shows the name of a value unless given a picture. */
withDefaults(
  defineProps<{
    label: string;
    items: readonly { readonly value: Value; readonly label: string }[];
    chosen?: Value | undefined;
    /** For bars of a single line. Only screen readers get the name then. */
    isUntitled?: boolean;
    /** Says beside the title what is chosen, for pictures that need a name. */
    isNamed?: boolean;
  }>(),
  { chosen: undefined },
);
const emit = defineEmits<{ choose: [value: Value, event: MouseEvent] }>();
defineSlots<{ default?: (props: { value: Value }) => unknown }>();
</script>

<template>
  <div class="flex flex-col gap-1" :class="{ 'shrink-0': isUntitled }">
    <p v-if="!isUntitled" class="text-tiny text-ink-soft" aria-hidden="true">
      {{ label }}
      <span v-if="isNamed" class="ps-1 text-ink">{{
        items.find(({ value }) => value === chosen)?.label
      }}</span>
    </p>
    <div role="group" :aria-label="label" class="flex flex-wrap gap-1">
      <BarButton
        v-for="item in items"
        :key="item.value"
        :label="item.label"
        :pressed="item.value === chosen"
        @click="emit('choose', item.value, $event)"
      >
        <slot :value="item.value">
          <span class="text-small" aria-hidden="true">{{ item.label }}</span>
        </slot>
      </BarButton>
    </div>
  </div>
</template>
