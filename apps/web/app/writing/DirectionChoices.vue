<script setup lang="ts">
import type { TextDirection } from '@zukumi/model';
import BarButton from '~/look/BarButton.vue';
import { directions } from './direction-icons';
import TextIcon from './TextIcon.vue';

/** Side from which the marked lines run. */
defineProps<{ chosen: TextDirection | null | undefined }>();
const emit = defineEmits<{ choose: [direction: TextDirection | null] }>();
const text = useText();
</script>

<template>
  <div class="flex items-center gap-1">
    <BarButton
      v-for="{ name, direction, icon } in directions"
      :key="name"
      :label="text(`formatting.${name}`)"
      :pressed="chosen === direction"
      @click="emit('choose', direction)"
    >
      <TextIcon :path="icon" />
    </BarButton>
  </div>
</template>
