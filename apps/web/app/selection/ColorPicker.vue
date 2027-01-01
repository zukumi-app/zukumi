<script setup lang="ts">
import { toFreeColor, type FreeColor } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { colorOf, mixFrom, white, type ColorMix } from './color-mix';
import { canPickFromScreen, pickFromScreen } from './pick-from-screen';
import { selectWhole } from './select-whole';

/** Any colour, from an area, by its code or from the screen. */
const { color } = defineProps<{
  /** `null` if there is none to begin with. */
  color: FreeColor | null;
}>();
const emit = defineEmits<{
  /** Not decided yet, `null` once that is over. */
  try: [color: FreeColor | null];
  choose: [color: FreeColor];
}>();
defineSlots<{
  /** Stands before the code. */
  default?: () => unknown;
}>();
const text = useText();

const problem = useId();
const code = useTemplateRef<{ inputRef: HTMLInputElement | null }>('code');
const strength = useTemplateRef<HTMLInputElement>('strength');
const mix = shallowRef<ColorMix>(color === null ? white : mixFrom(color, white));
const mixed = computed(() => colorOf(mix.value));
const typed = shallowRef(color ?? '');
const isWrong = shallowRef(false);
let isTrying = false;

watch(
  () => color,
  (next) => {
    if (next === null || next === mixed.value) return;
    mix.value = mixFrom(next, mix.value);
    show(next);
  },
);

function show(next: FreeColor): void {
  typed.value = next;
  isWrong.value = false;
}

function mixWith(part: Partial<ColorMix>): void {
  mix.value = { ...mix.value, ...part };
  isTrying = true;
  show(mixed.value);
  emit('try', mixed.value);
}

/** One step to undo, however far the pointer or a key has led. */
function settle(): void {
  if (!isTrying) return;
  isTrying = false;
  emit('choose', mixed.value);
  emit('try', null);
}

function choose(next: FreeColor): void {
  mix.value = mixFrom(next, mix.value);
  show(next);
  if (next !== color) emit('choose', next);
}

function takeCode(): void {
  const next = toFreeColor(typed.value);
  isWrong.value = next === null && typed.value.trim() !== '';
  if (next !== null) choose(next);
}

async function takeFromScreen(): Promise<void> {
  const next = await pickFromScreen();
  if (next !== null) choose(next);
}

const percent = (part: number, whole: number): number =>
  Math.min(100, Math.max(0, (part / whole) * 100));

function onArea(event: PointerEvent): void {
  const area = event.currentTarget;
  if (!(area instanceof HTMLElement)) return;
  if (event.type === 'pointerdown') {
    area.setPointerCapture(event.pointerId);
    strength.value?.focus();
  } else if (!area.hasPointerCapture(event.pointerId)) return;
  const { x, y, width, height } = area.getBoundingClientRect();
  mixWith({
    saturation: percent(event.clientX - x, width),
    brightness: 100 - percent(event.clientY - y, height),
  });
}

function onSlider(part: keyof ColorMix, { target }: Event): void {
  if (target instanceof HTMLInputElement) mixWith({ [part]: target.valueAsNumber });
}

onMounted(() => {
  // A finger only opens its keyboard by touching the field.
  if (globalThis.matchMedia('(pointer: coarse)').matches) return;
  code.value?.inputRef?.focus();
  code.value?.inputRef?.select();
});
onBeforeUnmount(() => {
  if (isTrying) emit('try', null);
});
</script>

<template>
  <div class="flex flex-col gap-2" @pointerup="settle" @keyup="settle" @focusout="settle">
    <div class="flex items-center gap-1" @click="selectWhole">
      <slot />
      <span class="sample shrink-0 rounded-note" :style="{ backgroundColor: mixed }" />
      <UInput
        ref="code"
        v-model="typed"
        class="min-w-0 flex-1"
        :ui="{ base: 'h-7 py-0 text-small' }"
        autocomplete="off"
        :aria-label="text('ownChoice.hex')"
        :aria-invalid="isWrong"
        :aria-describedby="isWrong ? problem : undefined"
        @change="takeCode"
        @keydown.enter.prevent="takeCode"
      />
      <BarButton
        v-if="canPickFromScreen()"
        :label="text('ownChoice.screen')"
        @click="takeFromScreen"
      >
        <AppIcon name="pipette" />
      </BarButton>
    </div>
    <p v-if="isWrong" :id="problem" role="alert" class="text-small text-danger">
      {{ text('ownChoice.wrongColor') }}
    </p>
    <!-- Two sliders in one place, for the keyboard and for screen readers. -->
    <div
      class="area relative cursor-crosshair touch-none rounded-sm"
      :style="{ '--hue': colorOf({ hue: mix.hue, saturation: 100, brightness: 100 }) }"
      @pointerdown.prevent="onArea"
      @mousedown.prevent
      @pointermove="onArea"
    >
      <input
        ref="strength"
        type="range"
        class="hidden-slider"
        :value="mix.saturation"
        :aria-label="text('ownChoice.saturation')"
        @input="onSlider('saturation', $event)"
      />
      <input
        type="range"
        class="hidden-slider"
        :value="mix.brightness"
        :aria-label="text('ownChoice.brightness')"
        @input="onSlider('brightness', $event)"
      />
      <span
        class="thumb"
        :style="{
          left: `${mix.saturation}%`,
          top: `${100 - mix.brightness}%`,
          backgroundColor: mixed,
        }"
      />
    </div>
    <input
      type="range"
      max="359"
      class="hue w-full"
      :value="mix.hue"
      :aria-label="text('ownChoice.hue')"
      @input="onSlider('hue', $event)"
      @change="settle"
    />
  </div>
</template>

<style scoped>
.sample,
.area,
.hue,
.thumb {
  /* Here the colour is the content. */
  forced-color-adjust: none;
}

.sample {
  block-size: 20px;
  border: 1px solid var(--zk-color-edge);
  inline-size: 20px;
}

.area {
  background:
    linear-gradient(to top, black, transparent), linear-gradient(to right, white, var(--hue));
  block-size: 90px;
}

.hidden-slider {
  position: absolute;
  inset: 0;
  block-size: 100%;
  inline-size: 100%;
  opacity: 0;
  pointer-events: none;
}

.thumb,
.hue::-webkit-slider-thumb {
  block-size: 16px;
  border: 2px solid white;
  border-radius: var(--zk-rounded-full);
  box-shadow: 0 0 0 1px var(--zk-color-edge);
  inline-size: 16px;
}

.thumb {
  position: absolute;
  pointer-events: none;
  translate: -50% -50%;
}

.hidden-slider:focus-visible ~ .thumb {
  outline: 2px solid var(--zk-color-focus);
  outline-offset: 2px;
}

.hue {
  appearance: none;
  background: linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red) center / 100%
    12px no-repeat;
  block-size: 24px;
  direction: ltr;
}

.hue::-webkit-slider-thumb {
  appearance: none;
}

.hue::-moz-range-thumb {
  block-size: 12px;
  border: 2px solid white;
  border-radius: var(--zk-rounded-full);
  background: transparent;
  box-shadow: 0 0 0 1px var(--zk-color-edge);
  inline-size: 12px;
}

@media (pointer: coarse) {
  .hue {
    block-size: 44px;
  }
}
</style>
