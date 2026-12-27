<script setup lang="ts">
import StripBar from '~/look/StripBar.vue';

/**
 * What usually comes after a round lies ready for whoever leads the workshop, until somebody shows
 * names and pointers again.
 */
const { mayControl, isBusy } = defineProps<{ mayControl: boolean; isBusy: boolean }>();
const emit = defineEmits<{ sort: []; vote: []; again: []; turnOff: [] }>();
const text = useText();
</script>

<template>
  <StripBar :label="text('notes.next.title')" data-area="strip">
    <div class="py-1.5 text-center">
      <p class="text-title">{{ text('notes.next.title') }}</p>
      <p class="text-small">{{ text('rounds.stillOn') }}</p>
    </div>
    <div class="flex flex-wrap items-center justify-center gap-1">
      <button v-if="mayControl" type="button" class="control" @click="emit('sort')">
        {{ text('notes.next.sort') }}
      </button>
      <button v-if="mayControl" type="button" class="control" @click="emit('vote')">
        {{ text('vote.start') }}
      </button>
      <button v-if="mayControl" type="button" class="control" @click="emit('again')">
        {{ text('rounds.again') }}
      </button>
      <UButton :label="text('rounds.turnOff')" :disabled="isBusy" @click="emit('turnOff')" />
    </div>
  </StripBar>
</template>

<style scoped>
.control {
  border-radius: var(--sr-rounded-sm);
  font-size: var(--sr-typography-label-font-size);
  font-weight: var(--sr-typography-label-font-weight);
  min-block-size: 36px;
  padding-inline: 10px;
  text-decoration: underline;
  text-underline-offset: 4px;
}

@media (pointer: coarse) {
  .control {
    min-block-size: 44px;
  }
}
</style>
