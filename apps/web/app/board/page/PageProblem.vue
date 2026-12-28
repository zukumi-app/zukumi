<script setup lang="ts">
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
</script>

<template>
  <BoardEnded
    v-if="board && hasLostAccess"
    reason="no_access"
    :owner="placeText.contact(board.place)"
    :is-visit="board.isVisit"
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
