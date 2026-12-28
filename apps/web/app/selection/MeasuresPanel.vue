<script setup lang="ts">
import type { Command } from '@zukumi/engine';
import { turnedRect, type BoardObject, type Operation, type Point, type Rect } from '@zukumi/model';
import { measureCommand, measuresOf, type MeasureName } from './measures';

/** Size, place and angle of an object as numbers. Every entry shows its effect at once. */
const { at, object, outer, height, isAnchored } = defineProps<{
  at: Point;
  object: BoardObject;
  /** The upright area around the object. */
  outer: Rect;
  /** Measured, for objects as high as their content. */
  height: number;
  /** It holds something that would have to move along but may not. */
  isAnchored: boolean;
}>();
const emit = defineEmits<{
  run: [command: Command];
  change: [operations: Operation[]];
  close: [];
}>();
const text = useText();
const { locale } = useI18n();

const box = computed(() =>
  turnedRect(
    object,
    () => undefined,
    () => height,
  ),
);
const isBent = computed(() => object.kind === 'connector' && object.props.bend !== 0);
const measures = computed(() => measuresOf(object, box.value, outer, isAnchored));

function change(name: MeasureName, value: number | null | undefined): void {
  if (typeof value !== 'number') return;
  if (name === 'bend') emit('change', [{ op: 'set', object: object.id, props: { bend: value } }]);
  else emit('run', measureCommand(name, value, outer));
}
</script>

<template>
  <UPopover
    open
    :content="{
      align: 'start',
      side: 'bottom',
      sideOffset: 8,
      onCloseAutoFocus: (event: Event) => event.preventDefault(),
    }"
    @update:open="emit('close')"
  >
    <!-- Gives the panel its place and its name. -->
    <span
      class="absolute size-px overflow-hidden"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      aria-hidden="true"
      >{{ text(object.kind === 'connector' ? 'commands.bend' : 'commands.measures') }}</span
    >
    <template #content>
      <div class="grid w-72 grid-cols-2 gap-3 p-4">
        <UFormField
          v-for="{ name, value, min } in measures"
          :key="name"
          :label="text(`measures.${name}`)"
          :class="{ 'col-span-2': name === 'bend' }"
          v-bind="name === 'bend' ? { help: text('measures.bendHint') } : {}"
        >
          <UInputNumber
            :locale="locale"
            :model-value="value"
            v-bind="min === undefined ? {} : { min }"
            size="md"
            class="w-full"
            @update:model-value="change(name, $event)"
          />
        </UFormField>
        <UButton
          v-if="object.kind === 'connector'"
          color="neutral"
          variant="outline"
          class="col-span-2 justify-center"
          :label="text('measures.automatic')"
          :disabled="!isBent"
          @click="change('bend', 0)"
        />
      </div>
    </template>
  </UPopover>
</template>
