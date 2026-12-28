<script setup lang="ts">
import type { PersonRef } from '@zukumi/model/service';
import StripBar from '~/look/StripBar.vue';
import StripButton from '~/look/StripButton.vue';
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
    <div class="flex flex-wrap items-center justify-center gap-1">
      <StripButton @click="emit('join')">
        {{ text('follow.join') }}
      </StripButton>
      <StripButton @click="emit('stay')">
        {{ text('follow.stay') }}
      </StripButton>
    </div>
  </StripBar>
</template>
