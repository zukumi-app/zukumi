<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';

/** Own votes for an object. A button without effect keeps the focus, so it is never disabled. */
const { given, left } = defineProps<{ given: number; left: number }>();
const emit = defineEmits<{ give: [change: 1 | -1] }>();
const text = useText();

function take(): void {
  if (given > 0) emit('give', -1);
}

function give(): void {
  if (left > 0) emit('give', 1);
}
</script>

<template>
  <BarButton
    :label="text('vote.take')"
    :keys="[{ value: '−' }]"
    :aria-disabled="given === 0"
    @click="take"
  >
    <AppIcon name="minus" />
  </BarButton>
  <p class="min-w-6 text-center text-label tabular-nums">
    <span aria-hidden="true">{{ given }}</span>
    <span class="sr-only">{{ text('vote.here', { count: given }) }}</span>
  </p>
  <BarButton
    :label="text('vote.give')"
    :keys="[{ value: '+' }]"
    :aria-disabled="left === 0"
    @click="give"
  >
    <AppIcon name="add" />
  </BarButton>
</template>
