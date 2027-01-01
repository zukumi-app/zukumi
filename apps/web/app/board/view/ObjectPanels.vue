<script setup lang="ts">
import type { Id } from '@zukumi/model';
import FrameList from '~/frames/FrameList.vue';
import DealPanel from '~/notes/DealPanel.vue';
import SortPanel from '~/notes/SortPanel.vue';
import OutlinePanel from '~/outline/OutlinePanel.vue';
import { useBoardFrameGoals } from './frame-goals';
import { useBoardListing, useBoardOutlineAdding } from './listing';
import { isTextFixed } from '~/selection/fixed';
import type { BoardCore } from './core';

/** The panels for what is on the board, at most one at a time. */
const { core } = defineProps<{ core: BoardCore }>();
const { board, voting, votes } = toRefs(core.props);
const { isFrameListOpen, isOutlineOpen } = core.models;
const { engineState } = core.state;
const { mayProtect } = core.habits;
const { mayEdit } = core.phase;
const { boardView } = core.objects;
const { authorDisplay, authors } = core.authorship;
const { writing } = core.writing;
const { ballot } = core.connecting;
const { change } = core.undoing;
const { chooseTool } = core.tools;
const { arranging, presentPeople } = core.arranging;
const { writers } = core.goals;
const { frames } = useBoardFrameGoals(core);
const { commandContext } = core.commands;
const { actInOutline, selectInOutline, visibleOrder, showFrame, closeFrameList } =
  useBoardListing(core);
const { addInOutline } = useBoardOutlineAdding(core);

/** Names arrive later than the board, and then the list has to ask again. */
const personName = computed(() => {
  toValue(core.naming.peopleRevision);
  return (account: Id) => core.labels.describing.personName(account);
});
</script>

<template>
  <SortPanel
    v-if="arranging.mode.value === 'sort'"
    :notes="arranging.notes.value"
    :votes="votes"
    :author-display="authorDisplay"
    :language="board.language"
    :name-of="(person) => writers.get(person) ?? null"
    @preview="arranging.showColumns"
    @apply="arranging.confirm"
    @close="arranging.close"
  />
  <DealPanel
    v-else-if="arranging.mode.value === 'deal'"
    :notes="arranging.notes.value"
    :people="presentPeople"
    :frames="frames"
    @columns="arranging.showColumns"
    @frames="arranging.showDeal"
    @apply="arranging.confirm"
    @close="arranging.close"
  />
  <FrameList
    v-else-if="isFrameListOpen && boardView"
    :view="boardView"
    :selected="engineState?.selection ?? []"
    :is-read-only="!mayEdit"
    @show="showFrame"
    @change="change"
    @add="chooseTool('frame')"
    @close="closeFrameList"
  />
  <OutlinePanel
    v-else-if="isOutlineOpen && boardView"
    :ref="core.outline.outlinePanel"
    :view="boardView"
    :language="board.language"
    :order="visibleOrder"
    :author-of="authors.authorOf"
    :person-name="personName"
    :is-fixed="(object) => isTextFixed(object, mayProtect)"
    :selected="engineState?.selection ?? []"
    :context="commandContext"
    :written="writing.object.value"
    :counts="ballot.counts.value"
    :can-get-votes="ballot.canGetVotes"
    :refusals="ballot.refusals"
    :votes-left="voting.own.value?.left ?? null"
    @select="selectInOutline"
    @act="actInOutline"
    @vote="(object, change) => ballot.give(change, object)"
    @write="writing.writeAt"
    @run="writing.run"
    @refocus="writing.refocus"
    @stop-writing="writing.end"
    @add="addInOutline"
    @close="isOutlineOpen = false"
  />
</template>
