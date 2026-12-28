<script setup lang="ts">
import { shapeVariants, type ConnectorProps, type ShapeVariant } from '@zukumi/model';
import RouteChoice from '~/connectors/RouteChoice.vue';
import type { DragOutListeners } from '~/toolbar/drag-out';
import { shapeCommand } from './shape-command';
import ShapeGrid from './ShapeGrid.vue';

/** All shapes. Those used last come first in a row of their own, the others keep their place. */
const props = withDefaults(
  defineProps<{
    label: string;
    chosen?: ShapeVariant | undefined;
    recent?: readonly ShapeVariant[];
    /** Offers connectors as well, for whoever is looking for a new object. */
    hasConnectors?: boolean;
    listenersFor?: ((variant: ShapeVariant) => DragOutListeners) | undefined;
  }>(),
  { chosen: undefined, recent: () => [], listenersFor: undefined },
);
const emit = defineEmits<{
  choose: [variant: ShapeVariant, event: MouseEvent];
  connect: [route: ConnectorProps['route'], event: MouseEvent];
}>();

const text = useText();
const { keysOf } = useKeyNames();
const panel = useTemplateRef<HTMLElement>('panel');
const lookedAt = shallowRef<ShapeVariant | null>(null);
const named = computed(() => lookedAt.value ?? props.chosen);
const keys = computed(() => {
  const command = named.value === undefined ? undefined : shapeCommand(named.value);
  return command === undefined ? [] : keysOf(command);
});

/** For whoever opens the panel with the keyboard. */
function focusChosen(): void {
  panel.value?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
}
defineExpose({ focusChosen });
</script>

<template>
  <div ref="panel" role="group" :aria-label="label" class="flex flex-col gap-2">
    <template v-if="recent.length > 1">
      <p class="text-tiny text-ink-soft" aria-hidden="true">{{ text('shape.recent') }}</p>
      <ShapeGrid
        :shapes="recent"
        :label="text('shape.recent')"
        :chosen="chosen"
        :listeners-for="listenersFor"
        @choose="(variant, event) => emit('choose', variant, event)"
        @look="lookedAt = $event"
      />
      <p class="text-tiny text-ink-soft" aria-hidden="true">{{ text('shape.all') }}</p>
    </template>
    <ShapeGrid
      :shapes="shapeVariants"
      :label="text('shape.all')"
      :chosen="chosen"
      :listeners-for="listenersFor"
      @choose="(variant, event) => emit('choose', variant, event)"
      @look="lookedAt = $event"
    />
    <RouteChoice
      v-if="hasConnectors"
      :label="text('shape.connectors')"
      @choose="(route, event) => emit('connect', route, event)"
    />
    <!-- Every button has its name already. This line is for those who only see the pictures. -->
    <p
      class="flex min-h-7 items-center justify-between border-t border-line px-1 pt-2 text-small"
      aria-hidden="true"
    >
      <template v-if="named">
        {{ text(`variant.${named}`) }}
        <UKbd v-for="cap in keys" :key="cap.value" :value="cap.value" />
      </template>
    </p>
  </div>
</template>
