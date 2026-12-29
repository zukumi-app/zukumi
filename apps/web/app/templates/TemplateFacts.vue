<script setup lang="ts">
import type { TemplateOffer } from '@zukumi/model/service';
import type { OfferedTemplate } from './template-list';

/** What a built-in template is for, for how many people and how long, or who can use a saved one. */
const { template } = defineProps<{ template: OfferedTemplate }>();
const text = useText();

function groupSize({ from, to }: TemplateOffer['people']): string {
  return from === to
    ? text('templates.exactly', { count: from })
    : text('templates.people', { from, to });
}
</script>

<template>
  <template v-if="'key' in template">
    <span class="flex-1 text-small">{{ template.purpose }}</span>
    <span class="flex flex-wrap gap-x-4 text-small text-ink-soft tabular-nums">
      <span>{{ text('templates.minutes', template.minutes) }}</span>
      <span>{{ groupSize(template.people) }}</span>
    </span>
  </template>
  <span v-else class="text-small text-ink-soft">
    {{
      template.audience.type === 'team'
        ? text('templates.audience.team', { name: template.audience.name })
        : text(`templates.audience.${template.audience.type}`)
    }}
  </span>
</template>
