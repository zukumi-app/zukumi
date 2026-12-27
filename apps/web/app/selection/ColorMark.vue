<script setup lang="ts">
/** Shows on a button which colour is chosen. */
const { token, isLine = false } = defineProps<{
  /** Name of the colour token, `null` for no colour, `undefined` for several. */
  token: string | null | undefined;
  isLine?: boolean;
}>();

const color = computed(() =>
  token === null || token === undefined ? undefined : `var(--sr-color-${token})`,
);
</script>

<template>
  <span
    class="mark"
    :class="{ line: isLine, none: token === null, mixed: token === undefined }"
    :style="{ '--mark': color }"
    aria-hidden="true"
  />
</template>

<style scoped>
.mark {
  border: 1px solid var(--sr-color-edge);
  border-radius: var(--sr-rounded-note);
  background-color: var(--mark, transparent);
  block-size: 20px;
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inline-size: 20px;
}

.mark.line {
  border: 4px solid var(--mark, var(--sr-color-edge));
  background-color: transparent;
}

.mark.mixed {
  border-style: dashed;
}

.mark.none {
  border: 1px solid var(--sr-color-edge);
  background-image: linear-gradient(
    to top right,
    transparent 47%,
    var(--sr-color-danger) 47% 53%,
    transparent 53%
  );
}
</style>
