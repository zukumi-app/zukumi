<script setup lang="ts">
import { isFreeColor, type FreeColor } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import ColorPicker from './ColorPicker.vue';
import { codeOf, forgetColor, ownColors, rememberColor } from './free-color';
import SwatchButton from './SwatchButton.vue';

/** Beside the named colours: any other. */
const { chosen, token } = defineProps<{
  chosen: string | undefined;
  /** What stands for the chosen colour, `null` for none, `undefined` for several. */
  token: string | null | undefined;
}>();
const emit = defineEmits<{
  choose: [color: FreeColor];
  try: [color: FreeColor | null];
}>();
const text = useText();

const group = useTemplateRef<HTMLElement>('group');
/** The picker takes the place of everything else, so that the panel stays small. */
const isMixing = defineModel<boolean>('mixing', { required: true });
const current = computed(() => (token === null || token === undefined ? null : codeOf(token)));
/** A colour of somebody else, or one that has left the row. */
const unlisted = computed(() =>
  chosen !== undefined && isFreeColor(chosen) && !ownColors.value.includes(chosen) ? chosen : null,
);
/** What this visit to the picker has added. The next try takes its place. */
let step: FreeColor | null = null;

function mix(): void {
  isMixing.value = true;
  step = null;
}

async function leave(): Promise<void> {
  isMixing.value = false;
  await nextTick();
  group.value?.querySelector<HTMLElement>('.swatch')?.focus();
}

onBeforeUnmount(() => {
  isMixing.value = false;
});

function take(color: FreeColor): void {
  const isNew = rememberColor(color, step);
  step = isNew ? color : null;
  emit('choose', color);
}

/** The focus goes to the colour that moves up, or else to the button for another one. */
async function remove(color: FreeColor): Promise<void> {
  const index = ownColors.value.indexOf(color);
  if (step === color) step = null;
  forgetColor(color);
  await nextTick();
  const buttons = group.value?.querySelectorAll<HTMLElement>('.swatch') ?? [];
  (buttons[index + 1] ?? buttons[buttons.length - 1])?.focus();
}
</script>

<template>
  <div @pointerdown.stop @mousedown.stop>
    <ColorPicker
      v-if="isMixing"
      class="w-48 pointer-coarse:w-44"
      :color="current"
      @try="emit('try', $event)"
      @choose="take"
    >
      <BarButton :label="text('ownChoice.colors')" @click="leave">
        <AppIcon name="arrow" class="rotate-180 rtl:rotate-0" />
      </BarButton>
    </ColorPicker>
    <div
      v-else
      ref="group"
      role="group"
      :aria-label="text('ownChoice.colors')"
      class="flex flex-wrap"
    >
      <SwatchButton
        icon="add"
        :color="unlisted ?? ''"
        :is-chosen="unlisted !== null"
        :aria-label="text('ownChoice.color')"
        :aria-description="unlisted ?? undefined"
        @click="mix"
      />
      <div v-for="color in ownColors" :key="color" class="own relative flex">
        <SwatchButton
          :color="color"
          :is-chosen="color === chosen"
          :aria-label="color"
          :aria-pressed="color === chosen"
          aria-keyshortcuts="Delete"
          @click="emit('choose', color)"
          @keydown.delete.stop.prevent="remove(color)"
        />
        <button
          type="button"
          class="remove grid place-items-center"
          :aria-label="text('ownChoice.remove', { color })"
          @click="remove(color)"
        >
          <AppIcon name="close" class="cross" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.remove {
  position: absolute;
  z-index: 1;
  block-size: 16px;
  border: 1px solid var(--zk-color-edge);
  border-radius: var(--zk-rounded-full);
  background: var(--zk-color-raised);
  color: var(--zk-color-ink);
  inline-size: 16px;
  inset-block-start: -6px;
  inset-inline-end: -6px;
  opacity: 0;
}

.own:hover > .remove,
.own:focus-within > .remove {
  opacity: 1;
}

.cross {
  block-size: 12px;
  inline-size: 12px;
}

/* A finger cannot hover, so the button stands beside the chosen colour, large enough to touch. */
@media (pointer: coarse) {
  .remove {
    display: none;
  }

  .swatch[aria-pressed='true'] + .remove {
    position: static;
    display: grid;
    block-size: 44px;
    border: 0;
    inline-size: 44px;
    opacity: 1;
  }

  .cross {
    block-size: 20px;
    inline-size: 20px;
  }
}
</style>
