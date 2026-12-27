<script setup lang="ts">
import type { OfferedTemplate } from './template-list';
import { pictureOf } from '~/overview/picture';
import { previewItems, previewView } from '~/overview/preview';
import PreviewPicture from '~/overview/PreviewPicture.vue';

/**
 * What a template looks like. A built-in one tells what it is for, for how many people and how long, a
 * saved one who can use it.
 */
const { template, isDisabled } = defineProps<{ template: OfferedTemplate; isDisabled: boolean }>();
const emit = defineEmits<{ choose: [] }>();

const text = useText();
const picture = computed(() =>
  pictureOf(template.objects, previewView(previewItems(template.objects))),
);
</script>

<template>
  <button
    type="button"
    class="flex w-full flex-col overflow-hidden rounded-md border border-line bg-raised text-start hover:border-edge disabled:text-on-disabled"
    :disabled="isDisabled"
    @click="emit('choose')"
  >
    <span class="block aspect-5/2 w-full border-b border-line bg-canvas p-2">
      <PreviewPicture :picture="picture" />
    </span>
    <span class="flex flex-1 flex-col gap-1.5 p-4">
      <span class="text-label">{{ template.name }}</span>
      <template v-if="'key' in template">
        <span class="flex-1 text-small">{{ template.purpose }}</span>
        <span class="flex flex-wrap gap-x-4 text-small text-ink-soft tabular-nums">
          <span>{{ text('templates.minutes', template.minutes) }}</span>
          <span>{{ text('templates.people', template.people) }}</span>
        </span>
      </template>
      <span v-else class="text-small text-ink-soft">
        {{
          template.audience.type === 'team'
            ? text('templates.audience.team', { name: template.audience.name })
            : text(`templates.audience.${template.audience.type}`)
        }}
      </span>
    </span>
  </button>
</template>
