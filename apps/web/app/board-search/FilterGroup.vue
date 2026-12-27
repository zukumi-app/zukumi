<script setup lang="ts" generic="Value extends string">
import ColorMark from '~/selection/ColorMark.vue';

/** Choices of one filter. Several of them widen the search. */
const { title, choices, chosen } = defineProps<{
  title: string;
  choices: readonly { value: Value; label: string; color?: string }[];
  chosen: readonly Value[];
}>();
const emit = defineEmits<{ toggle: [value: Value] }>();
const id = useId();
</script>

<template>
  <div v-if="choices.length > 0" role="group" :aria-labelledby="id">
    <h3 :id="id" class="pb-1 text-small text-ink-soft">{{ title }}</h3>
    <div class="flex flex-wrap gap-1">
      <button
        v-for="{ value, label, color } in choices"
        :key="value"
        type="button"
        class="choice"
        :aria-pressed="chosen.includes(value)"
        @click="emit('toggle', value)"
      >
        <ColorMark v-if="color" :token="color" />
        <span class="truncate">{{ label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.choice {
  align-items: center;
  border: 1px solid var(--sr-color-edge);
  border-radius: var(--sr-rounded-sm);
  display: flex;
  gap: 8px;
  max-inline-size: 100%;
  min-block-size: 36px;
  padding-inline: 10px;
}

.choice:hover {
  background: var(--sr-color-hover);
}

.choice[aria-pressed='true'] {
  background: var(--sr-color-active);
  color: var(--sr-color-on-active);
}

@media (pointer: coarse) {
  .choice {
    min-block-size: 44px;
  }
}
</style>
