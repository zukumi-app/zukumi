<script setup lang="ts">
import { keptInviter } from '~/joining/inviter';
import { isLinkGuest } from '~/joining/link-guest';
import type { PageCore } from './core';

/** What stands in the way of the board. */
const { core } = defineProps<{ core: PageCore }>();
const { text, problemText, id } = core.base;
const { board, closed, problem } = core.opened;
const { hasLostAccess, isMissing } = core.access;
const { placeText } = core.presenting;
const { lookAgain, load } = core.loading;
const { BoardEnded, GiveReason, AskForAccess } = core.parts;
/** Whom to ask. After a reload a guest without the board does not know. */
const contact = computed(() =>
  board.value === null ? keptInviter() : placeText.contact(board.value.place),
);
</script>

<template>
  <BoardEnded
    v-if="contact !== null && hasLostAccess"
    reason="no_access"
    :owner="contact"
    :is-visit="board?.isVisit === true"
  />
  <div
    v-else-if="problem"
    role="alert"
    class="flex max-w-md flex-col items-center gap-4 text-center"
  >
    <h1 class="text-title">{{ problemText(problem) }}</h1>
    <div class="flex flex-wrap justify-center gap-2">
      <UButton v-if="!isLinkGuest" :label="text('common.toOverview')" to="/" />
      <AskForAccess v-if="isMissing && !isLinkGuest" :board="id" @look="lookAgain" />
      <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
    </div>
  </div>
  <GiveReason
    v-else-if="closed"
    :board="closed.id"
    :name="closed.name"
    class="max-w-md"
    @given="load"
  />
  <p v-else role="status" class="late text-ink-soft">{{ text('board.loading') }}</p>
</template>
