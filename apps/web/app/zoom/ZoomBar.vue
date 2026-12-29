<script setup lang="ts">
import { fullSize, type Preferences } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { useRovingFocus } from '~/look/roving-focus';

const { zoom, size, hasNames, isColumn, isPhone, isMoving, hasMap, hasFrameList } = defineProps<{
  zoom: number;
  size: Preferences['toolbarSize'];
  /** Whether names stand below the tools, which makes the toolbar higher. */
  hasNames: boolean;
  /** Next to a wide toolbar there is only room for a short column. */
  isColumn: boolean;
  /** Shows nothing but the zoom, everything else waits in its menu. */
  isPhone: boolean;
  /** Whether a gesture on the board is going on. */
  isMoving: boolean;
  hasMap: boolean;
  hasFrameList: boolean;
}>();
const emit = defineEmits<{
  step: [direction: 1 | -1];
  all: [];
  map: [];
  frames: [];
}>();
defineSlots<{
  /** The open menu. It may arrive later than the click that opened it. */
  menu: (props: { at: HTMLElement; percent: string; close: () => void }) => unknown;
}>();

const text = useText();
const { keysOf } = useKeyNames();
const formats = useFormats();
const bar = useTemplateRef<HTMLElement>('bar');
const roving = useRovingFocus(bar);
const percent = computed(() =>
  new Intl.NumberFormat(formats.value, { style: 'percent' }).format(zoom / fullSize),
);

const opener = useTemplateRef<HTMLElement>('opener');
const isMenuOpen = shallowRef(false);

function closeMenu(): void {
  isMenuOpen.value = false;
}

// A finger that moves the board never becomes a click, which would close the menu.
watch(
  () => isPhone && isMoving,
  (isInTheWay) => {
    if (isInTheWay) closeMenu();
  },
);
</script>

<template>
  <div
    ref="bar"
    role="toolbar"
    :aria-label="text('zoom.label')"
    class="pointer-events-auto flex items-center"
    :class="
      isPhone
        ? 'phone'
        : ['view sized-bar floating', size, { upright: isColumn, nameless: isColumn || !hasNames }]
    "
    data-area="zoom"
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
  >
    <template v-if="!isPhone">
      <BarButton :label="text('frames.label')" :pressed="hasFrameList" @click="emit('frames')">
        <AppIcon name="frames" />
      </BarButton>
      <BarButton
        :label="text('zoom.map')"
        :keys="keysOf('map')"
        :pressed="hasMap"
        @click="emit('map')"
      >
        <AppIcon name="map" />
      </BarButton>
      <BarButton :label="text('zoom.all')" :keys="keysOf('show_all')" @click="emit('all')">
        <AppIcon name="all" />
      </BarButton>
    </template>
    <BarButton
      v-if="!isColumn"
      :label="text('zoom.out')"
      :keys="keysOf('zoom_out')"
      @click="emit('step', -1)"
    >
      <AppIcon name="minus" />
    </BarButton>
    <button
      ref="opener"
      type="button"
      class="shrink-0 text-small tabular-nums"
      :class="isPhone ? 'reach' : 'percent rounded-sm px-1 text-center hover:bg-hover'"
      :aria-label="text(isPhone ? 'zoom.view' : 'zoom.menu', { percent })"
      aria-haspopup="menu"
      :aria-expanded="isMenuOpen"
      @click="isMenuOpen = !isMenuOpen"
    >
      <span v-if="isPhone" class="floating grid h-8 min-w-14 place-items-center px-2">
        {{ percent }}
      </span>
      <template v-else>{{ percent }}</template>
    </button>
    <slot
      v-if="isMenuOpen && opener"
      name="menu"
      :at="opener"
      :percent="percent"
      :close="closeMenu"
    />
    <BarButton
      v-if="!isColumn"
      :label="text('zoom.in')"
      :keys="keysOf('zoom_in')"
      @click="emit('step', 1)"
    >
      <AppIcon name="add" />
    </BarButton>
  </div>
</template>

<style scoped>
/* As high as the tools, so that both bars end at the same height. */
.view .percent,
.view :deep(.bar-button) {
  block-size: max(var(--least), var(--tool-height));
}

.view .percent {
  min-inline-size: 48px;
}

/* On a smaller page the width belongs to the tools, so that the button for more of them stays in sight. */
@media (width < 1200px) {
  .view.large:not(.upright) {
    --bar-control: max(var(--least), 32px);
  }

  .view :deep(.bar-button) {
    padding-inline: 0;
  }
}

@media (width >= 1200px) {
  .view.sized-bar {
    --bar-control: max(var(--least), var(--bar-tool));
  }

  .view .percent {
    min-inline-size: 60px;
  }
}

.upright {
  flex-direction: column;
}

/* A low window has no room for a column above the toolbar and needs what there is for the panels. */
@media (height < 400px) {
  .upright {
    flex-direction: row;
  }

  .view.upright {
    --bar-padding: 6px;
    --tool-height: 36px;
  }
}

/* A finger also hits it at the edge of the board. What shows is smaller. */
.reach {
  margin: -12px -12px 0;
  padding: 12px 12px 4px;
}

.reach:focus-visible {
  outline-offset: -4px;
}
</style>
