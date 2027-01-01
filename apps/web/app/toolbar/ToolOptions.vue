<script setup lang="ts">
import { inkColors, paperColors } from '@zukumi/model';
import RouteChoice from '~/connectors/RouteChoice.vue';
import ColorChoice from '~/selection/ColorChoice.vue';
import { useRovingFocus } from '~/look/roving-focus';
import FormatChoice from '~/selection/FormatChoice.vue';
import SizeChoice from '~/selection/SizeChoice.vue';
import TextSizeChoice from '~/selection/TextSizeChoice.vue';
import { inkToken } from '~/selection/colors';
import { noteScaleOf, sizeStepOf } from '~/selection/changing-properties';
import type { ToolDefaults } from './templates';

/** Colour and form of the next object. They stay until the person chooses others. */
const { tool, defaults } = defineProps<{
  tool: 'note' | 'text' | 'connector';
  defaults: ToolDefaults;
}>();
const emit = defineEmits<{ change: [defaults: ToolDefaults] }>();

const text = useText();
const bar = useTemplateRef<HTMLElement>('bar');
const roving = useRovingFocus(bar);

function change<K extends keyof ToolDefaults>(kind: K, values: Partial<ToolDefaults[K]>): void {
  emit('change', { ...defaults, [kind]: { ...defaults[kind], ...values } });
}
</script>

<template>
  <div
    ref="bar"
    role="toolbar"
    :aria-label="text('tools.options', { tool: text(`kind.${tool}`) })"
    class="floating flex max-w-full items-center gap-3 overflow-x-auto px-3 py-2"
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
  >
    <template v-if="tool === 'note'">
      <FormatChoice :chosen="defaults.note.format" @choose="change('note', { format: $event })" />
      <ColorChoice
        :colors="paperColors"
        :label="text('note.color')"
        :token-of="(color) => `note-${color}`"
        :chosen="defaults.note.color"
        usual="straw"
        @choose="change('note', { color: $event })"
      />
      <SizeChoice
        :chosen="sizeStepOf(defaults.note.scale)"
        @choose="change('note', { scale: noteScaleOf($event) })"
      />
    </template>
    <template v-else-if="tool === 'text'">
      <TextSizeChoice
        :chosen="defaults.text.fontSize"
        @choose="change('text', { fontSize: $event })"
      />
      <ColorChoice
        mark="text"
        :colors="inkColors"
        :label="text('text.color')"
        :token-of="inkToken"
        :chosen="defaults.text.color"
        usual="ink"
        @choose="change('text', { color: $event })"
      />
    </template>
    <RouteChoice
      v-else
      is-untitled
      :chosen="defaults.connector.route"
      @choose="change('connector', { route: $event })"
    />
  </div>
</template>
