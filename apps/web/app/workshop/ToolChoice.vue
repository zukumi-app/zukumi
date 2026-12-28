<script setup lang="ts">
import { toolNameSchema, type ToolName } from '@zukumi/model/service';

/** Which tools the others see. Selecting always stays possible. */
const { tools } = defineProps<{ tools: readonly ToolName[] | null }>();
const emit = defineEmits<{ change: [tools: ToolName[] | null] }>();
const text = useText();

const offered = ['note', 'text', 'shape', 'connector', 'frame'] as const satisfies ToolName[];
const items = computed(() => offered.map((value) => ({ value, label: text(`kind.${value}`) })));
const chosen = computed(() => offered.filter((tool) => tools?.includes(tool) === true));

function choose(values: readonly string[]): void {
  const picked = values.flatMap((value) => toolNameSchema.safeParse(value).data ?? []);
  emit('change', picked.length === 0 ? null : ['select', 'hand', ...picked]);
}
</script>

<template>
  <UFormField :label="text('workshop.tools')">
    <USelect
      multiple
      :model-value="chosen"
      :items="items"
      :placeholder="text('tools.all')"
      class="w-full"
      @update:model-value="choose"
    />
  </UFormField>
</template>
