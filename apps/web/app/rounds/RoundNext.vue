<script setup lang="ts">
import StripBar from '~/look/StripBar.vue';
import StripButton from '~/look/StripButton.vue';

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
      <StripButton v-if="mayControl" @click="emit('sort')">
        {{ text('notes.next.sort') }}
      </StripButton>
      <StripButton v-if="mayControl" @click="emit('vote')">
        {{ text('vote.start') }}
      </StripButton>
      <StripButton v-if="mayControl" @click="emit('again')">
        {{ text('rounds.again') }}
      </StripButton>
      <UButton :label="text('rounds.turnOff')" :disabled="isBusy" @click="emit('turnOff')" />
    </div>
  </StripBar>
</template>
