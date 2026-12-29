<script setup lang="ts">
import type { TextDirection } from '@zukumi/model';
import BarButton from '~/look/BarButton.vue';
import { directionIcon } from './direction-icons';
import TextIcon from './TextIcon.vue';

/** Opens the choice of the writing direction. */
defineProps<{ direction: TextDirection | null | undefined }>();
const text = useText();
</script>

<template>
  <BarButton :label="text('formatting.direction')">
    <TextIcon :path="directionIcon(direction)" />
  </BarButton>
</template>
