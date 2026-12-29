<script setup lang="ts">
import type { Language } from '@zukumi/model';
import type { OfferedTemplate } from './template-list';
import { pictureOf, type Picture } from '~/overview/picture';
import PreviewPicture from '~/overview/PreviewPicture.vue';
import { loadTemplateObjects } from './routes';
import TemplateFacts from './TemplateFacts.vue';
import TemplatePicture from './TemplatePicture.vue';

/** One template with everything it puts on a board, before somebody decides to use it. */
const { template, language, isBusy } = defineProps<{
  template: OfferedTemplate;
  language: Language;
  isBusy: boolean;
}>();
const emit = defineEmits<{ use: []; back: [] }>();
const text = useText();

const whole = shallowRef<Picture | null>('key' in template ? null : pictureOf(template.objects));
if ('key' in template) {
  loadTemplateObjects(template, language)
    .then((objects) => {
      whole.value = pictureOf(objects);
    })
    // The small picture stays, and using the template says what is wrong.
    .catch(() => undefined);
}

const title = useTemplateRef<HTMLElement>('title');
onMounted(() => title.value?.focus());
</script>

<template>
  <section class="flex flex-col gap-4" aria-labelledby="template-name">
    <div class="h-[min(50dvh,30rem)] rounded-md border border-line bg-canvas p-3">
      <PreviewPicture v-if="whole !== null" :picture="whole" />
      <TemplatePicture v-else-if="'key' in template" :picture="template.picture" />
    </div>
    <h3 id="template-name" ref="title" tabindex="-1" class="text-title outline-none">
      <bdi>{{ template.name }}</bdi>
    </h3>
    <TemplateFacts :template="template" />
    <div class="flex flex-wrap gap-2">
      <UButton :label="text('templates.use')" :disabled="isBusy" @click="emit('use')" />
      <UButton
        color="neutral"
        variant="outline"
        :label="text('templates.back')"
        @click="emit('back')"
      />
    </div>
  </section>
</template>
