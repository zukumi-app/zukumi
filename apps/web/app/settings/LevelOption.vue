<script setup lang="ts">
import type { BarOption } from './option-levels';
import { useOffered } from './use-offered';

/**
 * An option of a bar, from its level on. Below it only what is in use shows, and stays until the
 * panel closes, so that nothing disappears under the pointer.
 */
const { option, isInUse } = defineProps<{ option: BarOption; isInUse: boolean }>();
defineSlots<{ default: () => unknown }>();
const offered = useOffered();
const wasInUse = shallowRef(false);
watchEffect(() => {
  if (isInUse) wasInUse.value = true;
});
</script>

<template>
  <slot v-if="offered(option, isInUse || wasInUse)" />
</template>
