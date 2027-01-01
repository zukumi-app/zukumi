<script setup lang="ts">
import type { EraserMode } from './eraser-mode';
import { inkColors, markerColors, markerWidths, penWidths } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import ColorChoice from '~/selection/ColorChoice.vue';
import { useRovingFocus } from '~/look/roving-focus';
import { inkToken, markerToken } from '~/selection/colors';
import ChoiceRow from '~/selection/ChoiceRow.vue';
import LevelOption from '~/settings/LevelOption.vue';
import type { DragOutListeners } from '~/toolbar/drag-out';
import type { ToolDefaults } from '~/toolbar/templates';

type Stroke = ToolDefaults['stroke'];
type Pen = Stroke['tool'];
/** Pen, marker and eraser belong together, so one place in the toolbar is enough for them. */
const { stroke, eraser, listenersFor } = defineProps<{
  stroke: Stroke;
  /** What the eraser takes, `null` while one of the others is chosen. */
  eraser: EraserMode | null;
  /** A drag chooses them as well. */
  listenersFor: (tool: Pen | 'eraser') => DragOutListeners;
}>();
const emit = defineEmits<{
  choose: [tool: Pen | 'eraser'];
  change: [stroke: Stroke];
  erase: [mode: EraserMode];
}>();

const text = useText();
const bar = useTemplateRef<HTMLElement>('bar');
const roving = useRovingFocus(bar);

const usual = completePreferences().toolDefaults.stroke;
const tools = ['pen', 'marker', 'eraser'] as const;
const chosen = computed(() => (eraser === null ? stroke.tool : 'eraser'));
const widths = computed(() =>
  [...(stroke.tool === 'pen' ? penWidths : markerWidths)].map((value: number) => ({
    value,
    label: `${String(value)} px`,
  })),
);
const modes = computed(() =>
  (['whole', 'part'] as const).map((value) => ({ value, label: text(`pen.erase.${value}`) })),
);

function setWidth(width: number): void {
  emit('change', { ...stroke, [stroke.tool]: { ...stroke[stroke.tool], width } });
}
</script>

<template>
  <div
    ref="bar"
    role="toolbar"
    :aria-label="text('tools.options', { tool: text(`commands.${chosen}`) })"
    class="floating flex max-w-full items-center gap-3 overflow-x-auto px-3 py-2"
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
  >
    <div role="group" :aria-label="text('pen.tool')" class="flex shrink-0 gap-1">
      <BarButton
        v-for="tool in tools"
        :key="tool"
        :label="text(`commands.${tool}`)"
        :pressed="tool === chosen"
        class="touch-none select-none"
        v-bind="listenersFor(tool)"
        @click="emit('choose', tool)"
      >
        <AppIcon :name="tool" />
      </BarButton>
    </div>
    <ChoiceRow
      v-if="eraser !== null"
      is-untitled
      :label="text('pen.erase.label')"
      :items="modes"
      :chosen="eraser"
      @choose="emit('erase', $event)"
    />
    <template v-else>
      <ColorChoice
        v-if="stroke.tool === 'pen'"
        mark="line"
        :colors="inkColors"
        :label="text('pen.color')"
        :token-of="inkToken"
        :chosen="stroke.pen.color"
        usual="ink"
        @choose="emit('change', { ...stroke, pen: { ...stroke.pen, color: $event } })"
      />
      <ColorChoice
        v-else
        mark="line"
        :colors="markerColors"
        :label="text('pen.color')"
        :token-of="markerToken"
        :chosen="stroke.marker.color"
        @choose="emit('change', { ...stroke, marker: { ...stroke.marker, color: $event } })"
      />
      <LevelOption
        :key="stroke.tool"
        option="lineWidth"
        :is-in-use="stroke[stroke.tool].width !== usual[stroke.tool].width"
      >
        <ChoiceRow
          is-untitled
          :label="text('shape.strokeWidth')"
          :items="widths"
          :chosen="stroke[stroke.tool].width"
          @choose="setWidth"
        />
      </LevelOption>
    </template>
  </div>
</template>
