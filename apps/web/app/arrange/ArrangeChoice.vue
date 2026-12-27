<script setup lang="ts">
import { commandOf, type CommandName } from '~/commands';
import type { BoardAction } from '~/commands/command';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import type { ObjectAction } from '~/selection/object-action';

/** Lines up, spreads and joins several objects. */
const { offered, side } = defineProps<{
  offered: ReadonlySet<ObjectAction>;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ act: [action: BoardAction] }>();
const text = useText();
const { keysOf } = useKeyNames();

const rows = [
  { name: 'align', commands: ['align_left', 'align_center', 'align_right'] },
  { name: 'alignVertically', commands: ['align_top', 'align_middle', 'align_bottom'] },
  { name: 'distribute', commands: ['distribute_x', 'distribute_y'] },
  { name: 'together', commands: ['grid', 'stack', 'frame_selection', 'group', 'ungroup'] },
] as const satisfies readonly { name: string; commands: readonly (CommandName & ObjectAction)[] }[];

const shown = computed(() =>
  rows
    .map((row) => ({ ...row, commands: row.commands.filter((name) => offered.has(name)) }))
    .filter(({ commands }) => commands.length > 0),
);
</script>

<template>
  <BarPopover :side="side" :label="text('arrange.label')">
    <template #button><AppIcon name="objectsLeft" /></template>
    <template #default="{ close }">
      <div v-for="{ name, commands } in shown" :key="name" class="flex flex-col gap-1">
        <p class="text-tiny text-ink-soft" aria-hidden="true">{{ text(`arrange.${name}`) }}</p>
        <div role="group" :aria-label="text(`arrange.${name}`)" class="flex gap-1">
          <BarButton
            v-for="command in commands"
            :key="command"
            :label="text(`commands.${command}`)"
            :keys="keysOf(command)"
            @click="(emit('act', commandOf[command].action), name === 'together' && close())"
          >
            <AppIcon :name="commandOf[command].icon ?? 'more'" />
          </BarButton>
        </div>
      </div>
    </template>
  </BarPopover>
</template>
