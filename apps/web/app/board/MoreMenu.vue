<script setup lang="ts">
import { useLaterParts } from '~/loading/use-later-parts';
import type { Right } from '@zukumi/model';
import type { BoardDetails, PersonRef } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import type { MoreAction } from './more-action';

/** What a board needs less often, and on a narrow page all that the header has no room for. */
const { board, right, people, unread, mayShare, mayFollow } = defineProps<{
  board: BoardDetails;
  right: Right;
  people: readonly PersonRef[];
  /** Comment threads with something new, `null` where there are no comments. */
  unread: number | null;
  mayShare: boolean;
  /** Not while nobody may learn who works where. */
  mayFollow: boolean;
}>();
const emit = defineEmits<{ act: [action: MoreAction]; follow: [person: PersonRef] }>();

const { rarePart } = useLaterParts();
const MorePanel = rarePart(() => import('./MorePanel.vue'));
const text = useText();
const isOpen = shallowRef(false);
const opener = useTemplateRef<HTMLElement>('opener');
</script>

<template>
  <div class="relative shrink-0">
    <button
      ref="opener"
      type="button"
      class="grid size-10 place-items-center rounded-sm hover:bg-hover pointer-coarse:size-11"
      :aria-label="text('board.more')"
      aria-haspopup="menu"
      :aria-expanded="isOpen"
      @click="isOpen = !isOpen"
    >
      <AppIcon name="more" />
    </button>
    <MorePanel
      v-if="isOpen && opener"
      :at="opener"
      :board="board"
      :right="right"
      :people="people"
      :unread="unread"
      :may-share="mayShare"
      :may-follow="mayFollow"
      @close="isOpen = false"
      @act="emit('act', $event)"
      @follow="emit('follow', $event)"
    />
    <span
      v-if="unread"
      class="pointer-events-none absolute -start-0.5 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-tiny text-on-signal tabular-nums sm:hidden"
    >
      <span aria-hidden="true">{{ unread }}</span>
      <span class="sr-only">{{ text('comments.unread', { count: unread }) }}</span>
    </span>
    <!-- Below the other one, because two long numbers have no room side by side. -->
    <span
      v-if="people.length > 0"
      class="pointer-events-none absolute end-0 -bottom-1 flex h-5 items-center gap-0.5 rounded-full bg-active px-1 text-tiny text-on-active tabular-nums sm:hidden"
    >
      <AppIcon name="people" class="size-3.5!" />
      <span aria-hidden="true">{{ people.length }}</span>
      <span class="sr-only">{{ text('people.more', { count: people.length }) }}</span>
    </span>
  </div>
</template>
