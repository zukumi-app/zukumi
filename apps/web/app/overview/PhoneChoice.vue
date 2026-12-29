<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { BoardFilter } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import MenuButton from '~/look/MenuButton.vue';
import { boardLayouts, boardOrders, type BoardChoice, type BoardLayout } from './choice';

/** Everything that arranges a long list, behind one button, so that a phone shows boards first. */
const { choice, filters, layout, isPicking } = defineProps<{
  choice: BoardChoice;
  filters: readonly BoardFilter[];
  layout: BoardLayout;
  isPicking: boolean;
}>();
const emit = defineEmits<{
  choose: [change: Partial<BoardChoice>];
  layout: [layout: BoardLayout];
  pick: [];
}>();
const text = useText();

function choices<Value extends string>(
  title: string,
  values: readonly Value[],
  {
    current,
    labelOf,
    choose,
  }: {
    current: Value;
    labelOf: (value: Value) => string;
    choose: (value: Value) => void;
  },
): DropdownMenuItem[] {
  return [
    { type: 'label', label: title },
    ...values.map((value): DropdownMenuItem => ({
      type: 'checkbox',
      label: labelOf(value),
      checked: value === current,
      onUpdateChecked: () => {
        choose(value);
      },
    })),
  ];
}

const items = computed<DropdownMenuItem[][]>(() => [
  choices(text('overview.show'), filters, {
    current: choice.show,
    labelOf: (value) => text(`overview.showing.${value}`),
    choose: (show) => {
      emit('choose', { show });
    },
  }),
  choices(text('overview.sort'), boardOrders, {
    current: choice.sort,
    labelOf: (value) => text(`overview.sorting.${value}`),
    choose: (sort) => {
      emit('choose', { sort });
    },
  }),
  choices(text('overview.layout'), boardLayouts, {
    current: layout,
    labelOf: (value) => text(`overview.layouts.${value}`),
    choose: (value) => {
      emit('layout', value);
    },
  }),
  [
    {
      label: text(isPicking ? 'overview.endPicking' : 'overview.pick'),
      onSelect: () => {
        emit('pick');
      },
    },
  ],
]);
</script>

<template>
  <MenuButton
    class="grid size-11 shrink-0 place-items-center rounded-sm hover:bg-hover aria-expanded:bg-active aria-expanded:text-on-active"
    :aria-label="text('overview.arrange')"
    :items="items"
    align="end"
  >
    <AppIcon name="settings" />
  </MenuButton>
</template>
