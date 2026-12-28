<script setup lang="ts">
import { commandOf, type CommandName } from '~/commands';
import { isAvailable, type BoardAction, type CommandContext } from '~/commands/command';
import { labelKeyOf } from '~/commands/label';
import AppIcon from '~/look/AppIcon.vue';
import type { IconName } from '~/look/icons';
import BarButton from '~/look/BarButton.vue';
import { useRovingFocus } from '~/look/roving-focus';
import type { Refusals } from '~/votes/own-votes';
import VoteCount from '~/votes/VoteCount.vue';

/** What can be done with the selected objects, the same as on the board. */
const { label, context, isSingle, mayWrite, votes, refusals } = defineProps<{
  /** Names what the actions are about. */
  label: string;
  context: CommandContext;
  /** Only one object is selected, so that it is clear what a comment is about. */
  isSingle: boolean;
  /** The object has a text the person may change. */
  mayWrite: boolean;
  /** Own votes for the object, `null` if it cannot get any now. */
  votes: number | null;
  refusals: Refusals;
}>();
const emit = defineEmits<{ write: []; act: [action: BoardAction]; vote: [change: 1 | -1] }>();
const text = useText();
const bar = useTemplateRef<HTMLElement>('bar');
const roving = useRovingFocus(bar);

const offered: readonly { readonly name: CommandName; readonly icon: IconName }[] = [
  { name: 'comment', icon: 'comment' },
  { name: 'move', icon: 'move' },
  { name: 'lock', icon: 'lock' },
  { name: 'delete', icon: 'trash' },
];
const actions = computed(() =>
  offered.filter(
    ({ name }) => isAvailable(commandOf[name], context) && (isSingle || name !== 'comment'),
  ),
);
</script>

<template>
  <div
    ref="bar"
    role="toolbar"
    :aria-label="label"
    class="flex flex-wrap items-center gap-1"
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
  >
    <BarButton v-if="mayWrite" :label="text('commands.open')" @click="emit('write')">
      <AppIcon name="pencil" />
    </BarButton>
    <VoteCount
      v-if="votes !== null"
      :given="votes"
      :refusals="refusals"
      @give="emit('vote', $event)"
    />
    <BarButton
      v-for="{ name, icon } in actions"
      :key="name"
      :label="text(labelKeyOf(name, context))"
      @click="emit('act', commandOf[name].action)"
    >
      <AppIcon :name="icon" />
    </BarButton>
    <BarButton :label="text('selection.more')" @click="emit('act', commandOf.menu.action)">
      <AppIcon name="more" />
    </BarButton>
  </div>
</template>
