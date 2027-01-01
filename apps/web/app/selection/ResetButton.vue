<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';

/** The way back to what new objects have, the same in every choice. */
const { effect, isUsual } = defineProps<{
  /** Says what happens. */
  effect: string;
  /** Nobody has chosen anything else. */
  isUsual: boolean;
}>();
const emit = defineEmits<{ reset: [] }>();
const text = useText();
</script>

<template>
  <BarButton
    :label="text('ownChoice.standard')"
    :aria-description="effect"
    :disabled="isUsual"
    @click="emit('reset')"
  >
    <AppIcon name="reset" />
  </BarButton>
</template>
