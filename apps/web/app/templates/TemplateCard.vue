<script setup lang="ts">
import type { OfferedTemplate } from './template-list';
import { pictureOf } from '~/overview/picture';
import PreviewPicture from '~/overview/PreviewPicture.vue';
import TemplateFacts from './TemplateFacts.vue';
import TemplatePicture from './TemplatePicture.vue';

/** What a template looks like and what it is for. */
const { template } = defineProps<{ template: OfferedTemplate }>();
const emit = defineEmits<{ choose: [] }>();
</script>

<template>
  <button
    type="button"
    class="flex w-full flex-col overflow-hidden rounded-md border border-line bg-raised text-start hover:border-edge"
    @click="emit('choose')"
  >
    <span class="block aspect-5/3 w-full border-b border-line bg-canvas p-2">
      <TemplatePicture v-if="'key' in template" :picture="template.picture" />
      <PreviewPicture v-else :picture="pictureOf(template.objects)" />
    </span>
    <span class="flex flex-1 flex-col gap-1.5 p-4">
      <span class="text-label"
        ><bdi>{{ template.name }}</bdi></span
      >
      <TemplateFacts :template="template" />
    </span>
  </button>
</template>
