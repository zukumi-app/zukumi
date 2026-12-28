<script setup lang="ts">
import StripBar from '~/look/StripBar.vue';
import StripButton from '~/look/StripButton.vue';

/** Says whose view this is. Any input ends it, the button is for whoever looks for a way out. */
defineProps<{ name: string }>();
const emit = defineEmits<{ stop: [] }>();
const text = useText();
</script>

<template>
  <StripBar>
    <p role="status" class="py-2">{{ text('follow.active', { name }) }}</p>
    <StripButton @click="emit('stop')">
      {{ text('follow.stop') }}
    </StripButton>
  </StripBar>
</template>
