<script setup lang="ts">
import type { NoteProps } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';

withDefaults(defineProps<{ chosen?: NoteProps['format'] | undefined }>(), { chosen: undefined });
const emit = defineEmits<{ choose: [value: NoteProps['format']] }>();
const text = useText();

const formats = [
  { value: 'normal', icon: 'noteNormal' },
  { value: 'wide', icon: 'noteWide' },
] as const;
</script>

<template>
  <div role="group" :aria-label="text('note.format')" class="flex shrink-0 gap-1">
    <BarButton
      v-for="{ value, icon } in formats"
      :key="value"
      :label="text(`note.${value}`)"
      :pressed="value === chosen"
      @click="emit('choose', value)"
    >
      <AppIcon :name="icon" />
    </BarButton>
  </div>
</template>
