<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { ToolbarSide } from '~/layout/slots';
import AppIcon from '~/look/AppIcon.vue';
import MenuButton from '~/look/MenuButton.vue';
import type { TooltipSide } from '~/look/tooltip-side';
import { DragOut } from './drag-out';

/** Moves the toolbar to another side, by dragging or with a menu, and changes its tools. */
const { side, openSide, toolsets } = defineProps<{
  side: ToolbarSide;
  openSide: TooltipSide;
  toolsets: readonly { readonly name: string; readonly tools: readonly string[] }[];
}>();
const emit = defineEmits<{
  grab: [];
  dock: [side: ToolbarSide];
  tools: [tools: readonly string[]];
}>();

const text = useText();
/** Narrow along the bar and as deep as the buttons beside it. */
const isUpright = computed(() => side === 'left' || side === 'right');
const drag = new DragOut<null>(() => {
  emit('grab');
});
const listeners = drag.listenersFor(null);

const places = computed<DropdownMenuItem[]>(() =>
  (['bottom', 'left', 'right', 'top'] as const).map((place) => ({
    type: 'checkbox',
    label: text(`tools.at.${place}`),
    checked: place === side,
    onUpdateChecked: () => {
      if (place !== side) emit('dock', place);
    },
  })),
);
const items = computed<DropdownMenuItem[][]>(() => {
  const choices = toolsets.map(({ name, tools }) => ({
    label: name,
    onSelect: () => {
      emit('tools', tools);
    },
  }));
  return choices.length === 0 ? [places.value] : [places.value, choices];
});

/** The click after a drag must not open the menu as well. */
function onClick(event: MouseEvent): void {
  if (drag.hasDragged) event.preventDefault();
}
</script>

<template>
  <MenuButton
    :items="items"
    :side="openSide"
    class="-order-1 grid shrink-0 cursor-grab touch-none place-items-center rounded-sm text-ink-soft select-none hover:bg-hover pointer-coarse:size-11"
    :class="isUpright ? 'h-(--bar-handle) w-(--bar-control)' : 'h-(--bar-control) w-(--bar-handle)'"
    :aria-label="text('tools.place')"
    v-bind="listeners"
    @click.capture="onClick"
    @keydown.down.stop
  >
    <AppIcon name="handle" />
  </MenuButton>
</template>
