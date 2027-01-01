<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { Preferences } from '@zukumi/model/service';
import AnchoredMenu from '~/look/AnchoredMenu.vue';
import AppIcon from '~/look/AppIcon.vue';
import { phoneItems, phoneRow } from './phone-items';
import { partItems, type ViewAction } from './view-actions';

/** All choices for the view. Loads apart from its button, because nobody needs it for the first click. */
const { at, percent, hasSelection, wheel, notePaper, start, isPhone, side, hasMap, hasFrameList } =
  defineProps<{
    /** The button that opens it. */
    at: HTMLElement;
    percent: string;
    hasSelection: boolean;
    wheel: Preferences['wheel'];
    notePaper: Preferences['notePaper'];
    /** Also offers what a wide page shows as buttons, in rows for a finger. */
    isPhone: boolean;
    side: 'left' | 'right';
    hasMap: boolean;
    hasFrameList: boolean;
    /** Whether the board has a start view. `null` for people who may not change that. */
    start: 'set' | 'unset' | null;
  }>();
const emit = defineEmits<{
  act: [action: ViewAction];
  wheel: [does: Preferences['wheel']];
  paper: [looks: Preferences['notePaper']];
  start: [what: 'set' | 'remove'];
  close: [];
}>();

const text = useText();
const { keysOf } = useKeyNames();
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
const selectionItem = computed<DropdownMenuItem>(() => ({
  label: text('zoom.selection'),
  kbds: keysOf('show_selection'),
  disabled: !hasSelection,
  onSelect: () => {
    emit('act', 'show_selection');
  },
}));
const viewItems = computed<DropdownMenuItem[]>(() => [
  {
    label: text('zoom.in'),
    kbds: keysOf('zoom_in'),
    onSelect: () => {
      emit('act', 'zoom_in');
    },
  },
  {
    label: text('zoom.out'),
    kbds: keysOf('zoom_out'),
    onSelect: () => {
      emit('act', 'zoom_out');
    },
  },
  {
    label: text('zoom.hundred'),
    kbds: keysOf('zoom_reset'),
    onSelect: () => {
      emit('act', 'zoom_reset');
    },
  },
  {
    label: text('zoom.all'),
    kbds: keysOf('show_all'),
    onSelect: () => {
      emit('act', 'show_all');
    },
  },
  selectionItem.value,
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
const otherItems = computed<DropdownMenuItem[][]>(() => [
  ...(start === null ? [] : [startItems.value]),
  habitItems.value,
]);
const act = (action: ViewAction): void => {
  emit('act', action);
};
const items = computed<DropdownMenuItem[][]>(() =>
  isPhone
    ? [
        ...phoneItems({ text, percent, hasMap, hasFrameList, act }),
        ...[[selectionItem.value], ...otherItems.value].map((group) =>
          group.map((item) => ({ ...item, class: phoneRow })),
        ),
      ]
    : [
        viewItems.value,
        partItems({ text, mapKeys: keysOf('map'), hasMap, hasFrameList, act }),
        ...otherItems.value,
      ],
);
const phoneAlign = computed(() => (side === 'left' ? 'start' : 'end'));
</script>

<template>
  <AnchoredMenu
    :at="at"
    :items="items"
    :side="isPhone ? 'bottom' : 'top'"
    :align="isPhone ? phoneAlign : 'center'"
    @close="emit('close')"
  >
    <template #percent-label>
      <span aria-hidden="true">{{ percent }}</span>
      <span class="sr-only">{{ text('zoom.toHundred', { percent }) }}</span>
    </template>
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
  </AnchoredMenu>
</template>

<style scoped>
.box {
  border: 1px solid var(--zk-color-edge);
}
</style>
