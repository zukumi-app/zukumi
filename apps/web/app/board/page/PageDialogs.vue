<script setup lang="ts">
import RoundStart from '~/rounds/RoundStart.vue';
import VoteRanking from '~/votes/VoteRanking.vue';
import AgendaEditor from '~/workshop/AgendaEditor.vue';
import { loadEngineParts } from '~/board/engine-parts';
import { can, type Id } from '@zukumi/model';
import { mayKeepAsTemplate } from '~/templates/may-keep';
import { isWorkshop } from '~/workshop/workshop-kind';
import type { BoardDetails } from '@zukumi/model/service';
import type { PageCore } from './core';

/** Dialogs over the board. */
const { core, board } = defineProps<{ core: PageCore; board: BoardDetails }>();
const { id } = core.base;
const { board: found, session, isSharing, areSettingsOpen } = core.opened;
const { right } = core.access;
const { boardView, roundPlaces } = core.view;
const {
  workshop,
  round,
  isRankingOpen,
  isAgendaOpen,
  agendaDraft,
  isNamingFacilitators,
  workshopState,
} = core.workshop;
const { reportedComment } = core.talk;
const { isFileOpen, mayTakeFile, isSavingTemplate, boardDialog } = core.dialogs;
const { everybody } = core.people;
const { closeAgenda } = core.agenda;
const { change } = core.saving;
const { rarePart } = core.later;
const withTexts = useAreaLoader();
const FacilitatorsDialog = rarePart(() => import('~/workshop/FacilitatorsDialog.vue'));
const ReportDialog = rarePart(() => import('~/reports/ReportDialog.vue'));
const BoardDialogs = rarePart(
  withTexts(['boards', 'sharing', 'teams'], () => import('~/board/BoardDialogs.vue')),
);
const BoardSettings = rarePart(
  withTexts(['boards', 'exporting'], () => import('~/board/BoardSettings.vue')),
);
const SaveTemplateDialog = rarePart(
  withTexts(['templates'], () => import('~/templates/SaveTemplateDialog.vue')),
);
const ShareDialog = rarePart(
  withTexts(['sharing', 'notifications'], () => import('~/access/ShareDialog.vue')),
);
const loadFileDialog = withTexts(['history'], () => import('~/board-file/BoardFileDialog.vue'));
const BoardFileDialog = rarePart(async () => {
  const [dialog] = await Promise.all([loadFileDialog(), loadEngineParts()]);
  return dialog;
});

/** The list lies over the board. */
function showRanked(object: Id): void {
  isRankingOpen.value = false;
  boardView.value?.showObject(object);
}
</script>

<template>
  <AgendaEditor
    v-if="isAgendaOpen && workshopState"
    :workshop="workshop"
    :state="workshopState"
    :frames="boardView?.frames() ?? []"
    :draft="agendaDraft"
    @close="closeAgenda"
  />
  <FacilitatorsDialog
    v-if="isNamingFacilitators"
    :board="id"
    :workshop="workshop"
    :present="everybody.slice(1)"
    @close="isNamingFacilitators = false"
  />
  <VoteRanking
    v-if="isRankingOpen && workshopState?.vote"
    :board="id"
    :latest="workshopState.vote.id"
    :name-of="(object) => boardView?.nameOf(object) ?? null"
    @show="showRanked"
    @close="isRankingOpen = false"
  />
  <RoundStart
    v-if="roundPlaces"
    :board="board.id"
    :present="everybody.length"
    :places="roundPlaces"
    :may-open-for-all="can(right, 'manage_access')"
    :is-open-for-all="workshopState?.isOpenForEditing ?? false"
    :start="round.start"
    :open-for-all="() => workshop.change({ isOpenForEditing: true })"
    @close="roundPlaces = null"
  />
  <SaveTemplateDialog
    v-if="isSavingTemplate && mayKeepAsTemplate(board, right)"
    :board="board"
    :frames="boardView?.frames() ?? []"
    @close="isSavingTemplate = false"
  />
  <BoardDialogs
    v-if="boardDialog"
    :board="{ ...board, right }"
    :shown="boardDialog"
    :objects="boardView?.allObjects().length ?? 0"
    @moved="found = $event"
    @close="boardDialog = null"
  />
  <BoardFileDialog
    v-if="isFileOpen && boardView"
    :board="board"
    :objects="() => boardView?.allObjects() ?? []"
    :unreadable="session?.unreadable ?? 0"
    :may-edit="can(right, 'edit_objects')"
    :may-save="() => mayTakeFile"
    :insert="boardView.insertFromFile"
    @close="isFileOpen = false"
  />
  <ReportDialog
    v-if="reportedComment"
    :board="board.id"
    :reported="reportedComment"
    @close="reportedComment = null"
  />
  <ShareDialog
    v-if="isSharing"
    :board="board"
    :is-read-only="board.isVisit"
    :is-for-workshop="workshopState !== null && isWorkshop(workshopState)"
    @close="isSharing = false"
  />
  <BoardSettings
    v-if="areSettingsOpen"
    :board="board"
    :may-change="can(right, 'change_settings')"
    @change="change"
    @start="boardView?.changeStart($event)"
    @close="areSettingsOpen = false"
  />
</template>
