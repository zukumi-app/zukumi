<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import type { Refusal, Refusals } from './own-votes';

/** Own votes for an object. A button without effect keeps the focus and says why it has none. */
const { given, refusals } = defineProps<{ given: number; refusals: Refusals }>();
const emit = defineEmits<{ give: [change: 1 | -1] }>();
const text = useText();
const reasonOf = (refusal: Refusal | null): string | undefined =>
  refusal === null ? undefined : text(`vote.refused.${refusal}`);
</script>

<template>
  <BarButton
    :label="text('vote.take')"
    :keys="[{ value: '−' }]"
    :reason="reasonOf(refusals.take)"
    @click="refusals.take === null && emit('give', -1)"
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
    :reason="reasonOf(refusals.give)"
    @click="refusals.give === null && emit('give', 1)"
  >
    <AppIcon name="add" />
  </BarButton>
</template>
