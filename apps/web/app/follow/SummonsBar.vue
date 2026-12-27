<script setup lang="ts">
import type { PersonRef } from '@zukumi/model';
import StripBar from '~/look/StripBar.vue';
import { usePersonName } from '~/people/use-person-name';

/** Keeps the way to the group open for somebody who was busy when it was called. */
const { by } = defineProps<{ by: PersonRef }>();
const emit = defineEmits<{ stay: []; join: [] }>();
const text = useText();
const personName = usePersonName();
</script>

<template>
  <StripBar>
    <p class="py-2" role="alert">{{ text('follow.summoned', { name: personName(by) }) }}</p>
    <div class="flex flex-wrap justify-center">
      <button
        type="button"
        class="min-h-9 rounded-sm px-3 text-label underline underline-offset-4 pointer-coarse:min-h-11"
        @click="emit('join')"
      >
        {{ text('follow.join') }}
      </button>
      <button
        type="button"
        class="min-h-9 rounded-sm px-3 text-label underline underline-offset-4 pointer-coarse:min-h-11"
        @click="emit('stay')"
      >
        {{ text('follow.stay') }}
      </button>
    </div>
  </StripBar>
</template>
