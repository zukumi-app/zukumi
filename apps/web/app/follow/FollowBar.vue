<script setup lang="ts">
import StripBar from '~/look/StripBar.vue';

/** Says whose view this is. Any input ends it, the button is for whoever looks for a way out. */
defineProps<{ name: string }>();
const emit = defineEmits<{ stop: [] }>();
const text = useText();
</script>

<template>
  <StripBar>
    <p role="status" class="py-2">{{ text('follow.active', { name }) }}</p>
    <button
      type="button"
      class="min-h-9 rounded-sm px-3 text-label underline underline-offset-4 pointer-coarse:min-h-11"
      @click="emit('stop')"
    >
      {{ text('follow.stop') }}
    </button>
  </StripBar>
</template>
