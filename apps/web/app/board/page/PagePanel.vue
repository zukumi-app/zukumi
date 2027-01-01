<script setup lang="ts">
import CommentPanel from '~/comments/CommentPanel.vue';
import PresenterNotes from '~/presentation/PresenterNotes.vue';
import ReportPanel from '~/reports/ReportPanel.vue';
import { usePageReported } from './reported';
import { can, type DocumentView } from '@zukumi/model';
import { currentMe } from '~/session/session';
import { areTurnsOffered } from '~/turns/offered';
import type { BoardDetails } from '@zukumi/model/service';
import type { PageCore } from './core';

/** What stands beside the board. */
const { core, board, viewNow } = defineProps<{
  core: PageCore;
  board: BoardDetails;
  /** The board as it is now. */
  viewNow: () => DocumentView | null;
}>();
const { id, route } = core.base;
/** A second window begins with the slide of the first one. */
const firstSlide = [route.query['notes']].flat()[0] ?? null;
const { isSharing } = core.opened;
const { right } = core.access;
const { boardView } = core.view;
const { workshop, powers, gathering, isIncognito } = core.workshop;
const { presentation, slides, presentedFrame } = core.presenting;
const { comments, reports } = core.talk;
const { panel } = core.panels;
const { viewed } = core.dialogs;
const { openFromList, showReported, mayRemoveReported, removeReported } = usePageReported(core);
const { loadPeople, everybody } = core.people;
const { rarePart } = core.later;
const withTexts = useAreaLoader();
const DeletedPanel = rarePart(withTexts(['history'], () => import('~/versions/DeletedPanel.vue')));
const EventPanel = rarePart(withTexts(['history'], () => import('~/versions/EventPanel.vue')));
const VersionPanel = rarePart(withTexts(['history'], () => import('~/versions/VersionPanel.vue')));
const PeoplePanel = rarePart(
  withTexts(['figures', 'sharing'], () => import('~/people/PeoplePanel.vue')),
);
const PlanPanel = rarePart(withTexts(['figures'], () => import('~/people/PlanPanel.vue')));
const TurnsPanel = rarePart(withTexts(['turns'], () => import('~/turns/TurnsPanel.vue')));
</script>

<template>
  <CommentPanel
    v-if="panel === 'comments' && comments"
    v-model:filter="comments.filter.value"
    :threads="comments.threads.value"
    :problem="comments.problem.value"
    :people="comments.people.value"
    :read-until="comments.readUntil.value"
    :own="comments.own.value"
    :opened="comments.openedThread.value?.id ?? null"
    :name-of="comments.nameOf"
    @open="openFromList"
    @retry="comments.retry"
    @close="panel = null"
  />
  <VersionPanel
    v-else-if="panel === 'versions'"
    :ref="core.dialogs.versionPanel"
    :board="board.id"
    :opened="viewed?.id ?? null"
    :may-delete="right === 'full'"
    @open="viewed = $event"
    @close="panel = null"
  />
  <DeletedPanel
    v-else-if="panel === 'deleted'"
    :board="board.id"
    :may-erase="right === 'full'"
    :view-now="viewNow"
    @restore="boardView?.bringBack($event)"
    @close="panel = null"
  />
  <EventPanel
    v-else-if="panel === 'events'"
    :board="board.id"
    :right="right"
    :view-now="viewNow"
    @close="panel = null"
  />
  <ReportPanel
    v-else-if="panel === 'reports' && powers.mayModerate && comments"
    :board="board.id"
    :reports="reports"
    :display="board.authorDisplay"
    :name-of="comments.nameOf"
    :may-remove="mayRemoveReported"
    @show="showReported"
    @remove="removeReported"
    @hide="boardView?.askToHide($event)"
    @close="panel = null"
  />
  <PeoplePanel
    v-else-if="panel === 'people' && currentMe"
    :board="id"
    :people="everybody"
    :own="currentMe.person.id"
    :may-edit="can(right, 'edit_objects')"
    :may-share="can(right, 'manage_access')"
    :may-follow="!isIncognito"
    :may-lead="areTurnsOffered && powers.mayControl"
    :may-remove="powers.mayModerate"
    :frames="boardView?.frames() ?? []"
    :target="boardView?.assignable() ?? null"
    :counts="boardView?.counts() ?? null"
    :load-people="loadPeople"
    @hold="boardView?.hold($event)"
    @follow="gathering.follow"
    @drag="(person, event) => boardView?.placing()?.drag(person, event)"
    @place="(person, frame) => boardView?.place(person, frame)"
    @assign="(person, object) => boardView?.assign(person, [object])"
    @release="(person, object) => boardView?.release(person, [object])"
    @plan="panel = 'plan'"
    @turns="panel = 'turns'"
    @invite="isSharing = true"
    @close="panel = null"
  />
  <PlanPanel
    v-else-if="panel === 'plan'"
    :people="everybody"
    :frames="boardView?.frames() ?? []"
    @all="boardView?.placing()?.previewAll($event)"
    @groups="boardView?.placing()?.previewGroups($event)"
    @frames="boardView?.placing()?.previewFrames($event)"
    @apply="
      boardView
        ?.placing()
        ?.confirm()
        .then(() => (panel = 'people'))
    "
    @end="boardView?.placing()?.close()"
    @close="panel = 'people'"
  />
  <TurnsPanel
    v-else-if="panel === 'turns' && powers.mayControl"
    :workshop="workshop"
    :people="everybody"
    @close="panel = null"
  />
  <PresenterNotes
    v-else-if="panel === 'speaker' && powers.mayControl"
    :board="board.id"
    :slides="slides"
    :shown="presentation.isPresenting.value ? presentedFrame : null"
    :first="firstSlide"
    @turn="presentation.turn"
    @close="panel = null"
  />
</template>
