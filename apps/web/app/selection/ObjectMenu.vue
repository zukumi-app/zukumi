<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { Point } from '@zukumi/model';
import type { Level } from '@zukumi/model/service';
import type { Command } from '~/commands';
import { isIdle, type BoardAction, type CommandContext } from '~/commands/command';
import { labelKeyOf } from '~/commands/label';
import { objectMenu, type MenuEntry, type Submenu } from '~/commands/object-menu';
import type { TextKey } from '~/composables/useText';
import { useFirstItem } from '~/look/first-item';
import { useSteadySubmenus } from '~/look/steady-submenus';
import { isWithin } from '~/settings/level';

/** Commands for the selection at the place where the person asked for them. */
const { at, level, context, isSeveral } = defineProps<{
  at: Point;
  /** Commands of a higher level stand behind "More". */
  level: Level;
  context: CommandContext;
  /** Every click adds to the selection. */
  isSeveral: boolean;
}>();
const emit = defineEmits<{
  close: [];
  act: [action: BoardAction];
  /** A command of a higher level was used. */
  more: [];
}>();
const text = useText();
const { keysOf } = useKeyNames();
useFirstItem();
useSteadySubmenus();

const titles = {
  edit: 'selection.edit',
  assign: 'assign.label',
  follow: 'connector.follow.label',
  connector: 'kind.connector',
  arrange: 'arrange.label',
  more: 'selection.more',
} as const satisfies Record<Submenu, TextKey>;

function item(command: Command): DropdownMenuItem {
  const { action } = command;
  // Under the title of its own menu the side says enough.
  const label = text(
    action.type === 'follow'
      ? `connector.follow.${action.side}`
      : labelKeyOf(command.name, context),
  );
  const run = () => {
    if (!isWithin(command.level, level)) emit('more');
    emit('act', action);
  };
  return command.name === 'several'
    ? { type: 'checkbox', label, checked: isSeveral, onUpdateChecked: run }
    : {
        label,
        kbds: keysOf(command.name),
        disabled: isIdle(command, context),
        onSelect: run,
      };
}

function itemFor(entry: MenuEntry): DropdownMenuItem {
  return 'submenu' in entry
    ? {
        label: text(titles[entry.submenu]),
        children: entry.parts.map((part) => part.map(item)),
      }
    : item(entry);
}

const items = computed(() => objectMenu(context, level).map((section) => section.map(itemFor)));
</script>

<template>
  <!-- Beside the pointer it can move up and down, so that all of it is visible near an edge. -->
  <UDropdownMenu
    open
    :modal="false"
    :items="items"
    :ui="{ item: 'hover:before:bg-elevated/50' }"
    :content="{ align: 'start', side: 'right', sideOffset: 2 }"
    @update:open="emit('close')"
  >
    <span
      class="absolute size-px"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      aria-hidden="true"
    />
  </UDropdownMenu>
</template>
