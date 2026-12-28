<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { Preferences } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import MenuButton from '~/look/MenuButton.vue';
import { useRovingFocus } from '~/look/roving-focus';

const {
  zoom,
  size,
  hasNames,
  hasSelection,
  wheel,
  notePaper,
  start,
  isColumn,
  hasMap,
  hasFrameList,
} = defineProps<{
  zoom: number;
  size: Preferences['toolbarSize'];
  /** Whether names stand below the tools, which makes the toolbar higher. */
  hasNames: boolean;
  hasSelection: boolean;
  wheel: Preferences['wheel'];
  notePaper: Preferences['notePaper'];
  /** Next to a wide toolbar there is only room for a short column. */
  isColumn: boolean;
  hasMap: boolean;
  hasFrameList: boolean;
  /** Whether the board has a start view. `null` for people who may not change that. */
  start: 'set' | 'unset' | null;
}>();
const emit = defineEmits<{
  step: [direction: 1 | -1];
  reset: [];
  all: [];
  map: [];
  frames: [];
  selection: [];
  wheel: [does: Preferences['wheel']];
  paper: [looks: Preferences['notePaper']];
  start: [what: 'set' | 'remove'];
}>();

const text = useText();
const { keysOf } = useKeyNames();
const formats = useFormats();
const bar = useTemplateRef<HTMLElement>('bar');
const roving = useRovingFocus(bar);
const percent = computed(() =>
  new Intl.NumberFormat(formats.value, { style: 'percent' }).format(zoom),
);
const startItems = computed<DropdownMenuItem[]>(() => [
  {
    label: text('zoom.setStart'),
    onSelect: () => {
      emit('start', 'set');
    },
  },
  ...(start === 'set'
    ? [
        {
          label: text('zoom.removeStart'),
          onSelect: () => {
            emit('start', 'remove');
          },
        },
      ]
    : []),
]);
const viewItems = computed<DropdownMenuItem[]>(() => [
  {
    label: text('zoom.in'),
    kbds: keysOf('zoom_in'),
    onSelect: () => {
      emit('step', 1);
    },
  },
  {
    label: text('zoom.out'),
    kbds: keysOf('zoom_out'),
    onSelect: () => {
      emit('step', -1);
    },
  },
  {
    label: text('zoom.hundred'),
    kbds: keysOf('zoom_reset'),
    onSelect: () => {
      emit('reset');
    },
  },
  {
    label: text('zoom.all'),
    kbds: keysOf('show_all'),
    onSelect: () => {
      emit('all');
    },
  },
  {
    label: text('zoom.selection'),
    kbds: keysOf('show_selection'),
    disabled: !hasSelection,
    onSelect: () => {
      emit('selection');
    },
  },
]);
const habitItems = computed<DropdownMenuItem[]>(() => [
  {
    type: 'checkbox',
    slot: 'wheel',
    // The box takes the place of the check mark, because it also shows that the choice is off.
    ui: { itemTrailingIcon: 'hidden' },
    label: text('zoom.wheel'),
    // Browsers do not tell a trackpad from a wheel.
    description: text('zoom.wheelHint'),
    checked: wheel === 'zoom',
    onUpdateChecked: (isChecked) => {
      emit('wheel', isChecked ? 'zoom' : 'pan');
    },
  },
  {
    type: 'checkbox',
    slot: 'paper',
    ui: { itemTrailingIcon: 'hidden' },
    label: text('zoom.paper'),
    checked: notePaper === 'raised',
    onUpdateChecked: (isChecked) => {
      emit('paper', isChecked ? 'raised' : 'flat');
    },
  },
]);
const items = computed<DropdownMenuItem[][]>(() => [
  viewItems.value,
  ...(start === null ? [] : [startItems.value]),
  habitItems.value,
]);
</script>

<template>
  <div
    ref="bar"
    role="toolbar"
    :aria-label="text('zoom.label')"
    class="view sized-bar floating pointer-events-auto flex items-center"
    :class="[size, { upright: isColumn, nameless: isColumn || !hasNames }]"
    data-area="zoom"
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
  >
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
    <BarButton
      v-if="!isColumn"
      :label="text('zoom.out')"
      :keys="keysOf('zoom_out')"
      @click="emit('step', -1)"
    >
      <AppIcon name="minus" />
    </BarButton>
    <MenuButton
      :items="items"
      side="top"
      class="percent shrink-0 rounded-sm px-1 text-center text-small tabular-nums hover:bg-hover"
      :aria-label="text('zoom.menu', { percent })"
    >
      {{ percent }}
      <template
        v-for="(isOn, name) in { wheel: wheel === 'zoom', paper: notePaper === 'raised' }"
        :key="name"
        #[`${name}-trailing`]
      >
        <span
          class="box grid size-5 shrink-0 place-items-center rounded-sm"
          :class="{ 'bg-active text-on-active': isOn }"
        >
          <AppIcon v-if="isOn" name="check" />
        </span>
      </template>
    </MenuButton>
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
.view :deep(.percent),
.view :deep(.bar-button) {
  block-size: max(var(--least), var(--tool-height));
}

.view :deep(.percent) {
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

  .view :deep(.percent) {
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

.box {
  border: 1px solid var(--zk-color-edge);
}
</style>
