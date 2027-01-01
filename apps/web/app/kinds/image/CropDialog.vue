<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';
import type { Id, ObjectOf, Operation } from '@zukumi/model';
import { cropped, cutOf, cutSides, withSide, type Cut, type CutSide } from './crop';

/** Cuts off the sides of a picture, by dragging them or with numbers. */
const { image, load } = defineProps<{
  image: ObjectOf<'image'>;
  load: (media: Id) => Promise<ImageBitmap>;
}>();
const emit = defineEmits<{ change: [operations: Operation[]]; close: [] }>();
const text = useText();

const cut = shallowRef<Cut>(cutOf(image.props.crop));
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const frame = useTemplateRef<HTMLElement>('frame');
/** Corners hold two sides at once. */
const grips = [
  ['left'],
  ['top'],
  ['right'],
  ['bottom'],
  ['left', 'top'],
  ['right', 'top'],
  ['right', 'bottom'],
  ['left', 'bottom'],
] as const satisfies readonly (readonly CutSide[])[];

onMounted(async () => {
  // Without the picture the numbers still work.
  const picture = await load(image.props.media).catch(() => null);
  if (picture === null || canvas.value === null) return;
  canvas.value.width = picture.width;
  canvas.value.height = picture.height;
  canvas.value.getContext('2d')?.drawImage(picture, 0, 0);
});

const rest = computed(() => ({
  left: `${String(cut.value.left)}%`,
  top: `${String(cut.value.top)}%`,
  right: `${String(cut.value.right)}%`,
  bottom: `${String(cut.value.bottom)}%`,
}));

function placeOf(sides: readonly CutSide[]): Record<string, string> {
  const across = sides.find((side) => side === 'left' || side === 'right');
  const down = sides.find((side) => side === 'top' || side === 'bottom');
  return {
    [across ?? 'left']: across === undefined ? '50%' : '0',
    [down ?? 'top']: down === undefined ? '50%' : '0',
  };
}

function drag(sides: readonly CutSide[], event: PointerEvent): void {
  const box = frame.value?.getBoundingClientRect();
  if (!(event.target instanceof Element) || !event.target.hasPointerCapture(event.pointerId))
    return;
  if (box === undefined) return;
  const x = ((event.clientX - box.x) / box.width) * 100;
  const y = ((event.clientY - box.y) / box.height) * 100;
  const percent = { left: x, top: y, right: 100 - x, bottom: 100 - y };
  cut.value = sides.reduce((next, side) => withSide(next, side, percent[side]), cut.value);
}

function hold(event: PointerEvent): void {
  if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId);
}

function save(): void {
  emit('change', [{ op: 'set', object: image.id, props: cropped(image.props, cut.value) }]);
  emit('close');
}
</script>

<template>
  <DialogFrame :title="text('picture.crop')" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <div class="mx-6 mt-2 grid place-items-center pointer-coarse:mt-6">
        <div ref="frame" class="relative" aria-hidden="true">
          <canvas ref="canvas" class="block max-h-[40dvh] max-w-full" />
          <div class="rest absolute" :style="rest">
            <span
              v-for="sides in grips"
              :key="sides.join()"
              class="grip absolute"
              :class="sides"
              :style="placeOf(sides)"
              @pointerdown.prevent="hold"
              @pointermove="drag(sides, $event)"
            />
          </div>
        </div>
      </div>
      <fieldset class="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <legend class="mb-2 text-small">{{ text('picture.cropHint') }}</legend>
        <UFormField v-for="side in cutSides" :key="side" :label="text(`picture.side.${side}`)">
          <UInput
            type="number"
            min="0"
            max="99"
            step="0.1"
            class="w-full"
            :model-value="cut[side]"
            @update:model-value="cut = withSide(cut, side, Number($event))"
          />
        </UFormField>
      </fieldset>
      <div class="flex gap-2">
        <UButton type="submit" :label="text('picture.crop')" />
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('picture.whole')"
          @click="cut = { left: 0, top: 0, right: 0, bottom: 0 }"
        />
      </div>
    </form>
  </DialogFrame>
</template>

<style scoped>
.rest {
  /* Covers what is cut off, wherever the sides are. */
  box-shadow: 0 0 0 100vmax var(--zk-color-scrim);
  clip-path: none;
  container-type: size;
  outline: 2px solid var(--zk-color-selection);
}

[aria-hidden] {
  overflow: clip;
  overflow-clip-margin: 12px;
}

@media (pointer: coarse) {
  [aria-hidden] {
    overflow-clip-margin: 22px;
  }
}

.grip {
  --size: 24px;

  block-size: var(--size);
  inline-size: var(--size);
  margin: calc(var(--size) / -2);
  touch-action: none;
}

.grip::after {
  position: absolute;
  border: 2px solid var(--zk-color-selection);
  border-radius: var(--zk-rounded-note);
  background: var(--zk-color-raised);
  content: '';
  inset: calc(var(--size) / 2 - 6px);
}

.left,
.right {
  cursor: ew-resize;
}

.top,
.bottom {
  cursor: ns-resize;
}

.left.top,
.right.bottom {
  cursor: nwse-resize;
}

.right.top,
.left.bottom {
  cursor: nesw-resize;
}

/* The handles in the middle go when they would cover those at the corners. */
@container (width < 48px) {
  .top:not(.left, .right),
  .bottom:not(.left, .right) {
    display: none;
  }
}

@container (height < 48px) {
  .left:not(.top, .bottom),
  .right:not(.top, .bottom) {
    display: none;
  }
}

@media (pointer: coarse) {
  .grip {
    --size: 44px;
  }

  @container (width < 88px) {
    .top:not(.left, .right),
    .bottom:not(.left, .right) {
      display: none;
    }
  }

  @container (height < 88px) {
    .left:not(.top, .bottom),
    .right:not(.top, .bottom) {
      display: none;
    }
  }
}
</style>
