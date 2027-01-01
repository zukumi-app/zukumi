<script setup lang="ts">
import type { DocumentView } from '@zukumi/model';
import ShortcutHelp from '~/keyboard/ShortcutHelp.vue';
import ReportDialog from '~/reports/ReportDialog.vue';
import UnsavedPanel from '~/saving/UnsavedPanel.vue';
import MoveDialog from '~/selection/MoveDialog.vue';
import BoardEnded from '../BoardEnded.vue';
import { useBoardExportEnding } from './export-ending';
import { useBoardFrameGoals } from './frame-goals';
import { useBoardMoving } from './moving';
import { useBoardUnsaved } from './unsaved';
import { hasOwnWork } from '~/connection/use-end-notice';
import { currentMe } from '~/session/session';
import type { BoardCore } from './core';

/** Dialogs for the board as a whole. */
const { core } = defineProps<{ core: BoardCore }>();
const { board, votes, voting, finishWorkshop, hasHistory } = toRefs(core.props);
const { isUnsavedOpen, isHelpOpen, exporting, isClosing } = core.models;
const { placeText } = core.tellers;
const { host, canvasSize } = core.elements;
const { engineState, sessionState, isStorageLost, isMoving, reported } = core.state;
const { notePaper } = core.habits;
const { ended, endShown, mayEdit, postpone } = core.phase;
const { boardView, others } = core.objects;
const { pictures } = core.contents;
const { assigningState, loadNamedPeople } = core.naming;
const { placeable } = core.movable;
const { describing } = core.labels;
const { goals } = useBoardFrameGoals(core);
const { commandContext } = core.commands;
const { moveBy, moveIntoFrame } = useBoardMoving(core);
const { endMoving } = core.places;
const { exportStart, isDrawingArea, exportArea } = core.exports;
const { endDrawing, endExport, leaveForSettings } = useBoardExportEnding(core);
const { reconnect } = core.connection;
const { showObjects } = core.returning;
const { insertText, addLateNote, adoptChange, discardChange } = useBoardUnsaved(core);
const { rarePart } = core.later;
/** Dialogs ask for these also after they have closed, when their properties no longer change. */
const mayName = (): boolean => assigningState.value !== 'unnamed';
const mayExport = (): boolean => commandContext.value.mayExport;
const viewNow = (): DocumentView | null => boardView.value;
const isWorkAtRisk = computed(() => {
  if (!isStorageLost.value || sessionState.value === null) return false;
  const waitingPictures = pictures.uploads.value.length + pictures.preparing.value;
  return hasOwnWork({ ...sessionState.value, waitingPictures });
});
const withTexts = useAreaLoader();
const ClosingDialog = rarePart(
  withTexts(['exporting', 'history'], () => import('~/closing/ClosingDialog.vue')),
);
const ExportDialog = rarePart(
  withTexts(['exporting'], () => import('~/exporting/ExportDialog.vue')),
);
const AreaPicker = rarePart(withTexts(['exporting'], () => import('~/exporting/AreaPicker.vue')));
</script>

<template>
  <ClosingDialog
    v-if="isClosing && boardView && !ended"
    :board="board"
    :view="boardView"
    :votes="votes"
    :vote="voting.vote.value"
    :is-hidden="core.objects.isHidden"
    :note-paper="notePaper"
    :may-export="mayExport"
    :may-edit="mayEdit"
    :may-name="mayName"
    :view-now="viewNow"
    :has-history="hasHistory"
    :name-of="describing.shortName"
    :figure-of="core.figures.figureInExport"
    :load-people="loadNamedPeople"
    :load-picture="pictures.load"
    :insert="core.files.insertFromFile"
    :finish="finishWorkshop"
    @close="isClosing = false"
  />
  <Teleport v-if="exporting && isDrawingArea && commandContext.mayExport && engineState" :to="host">
    <AreaPicker
      :purpose="exporting"
      :view="engineState.view"
      :canvas="canvasSize"
      @show="core.desk?.engine.camera.ensureVisible($event)"
      @confirm="endDrawing"
      @cancel="endDrawing(null)"
    />
  </Teleport>
  <ExportDialog
    v-else-if="exporting && commandContext.mayExport && boardView && !ended"
    :purpose="exporting"
    :board="board"
    :view="boardView"
    :start="exportStart"
    :area="exportArea"
    :selection="engineState?.selection ?? []"
    :may-export="mayExport"
    :unreadable="sessionState?.unreadable ?? 0"
    :votes="votes"
    :note-paper="notePaper"
    :may-name="mayName"
    :view-now="viewNow"
    :name-of="describing.shortName"
    :figure-of="core.figures.figureInExport"
    :load-people="loadNamedPeople"
    :load-picture="pictures.load"
    @draw="isDrawingArea = true"
    @settings="leaveForSettings"
    @close="endExport"
  />
  <MoveDialog
    v-if="isMoving"
    :objects="placeable"
    :others="others"
    :frames="goals"
    :bounds-of="(id) => core.desk?.engine.bounds(id) ?? null"
    @move="moveBy"
    @into="moveIntoFrame"
    @close="endMoving"
  />
  <ReportDialog
    v-if="reported"
    :board="board.id"
    :reported="{ object: reported }"
    @close="reported = null"
  />
  <ShortcutHelp
    v-if="isHelpOpen"
    :single-keys="currentMe?.preferences.singleKeyShortcuts ?? true"
    :without="assigningState === 'on' ? [] : ['assign_me']"
    @close="isHelpOpen = false"
  />
  <UnsavedPanel
    v-if="isUnsavedOpen && sessionState"
    :state="sessionState"
    :insert="insertText"
    :adopt="adoptChange"
    @close="isUnsavedOpen = false"
    @forget="core.desk?.session?.forgetText($event)"
    @show="showObjects"
    @understood="core.desk?.session?.acknowledgeOverruled()"
    @discard="discardChange"
    @add-late="addLateNote"
    @forget-late="core.desk?.session?.forgetLate($event)"
  />
  <BoardEnded
    v-if="ended"
    :reason="ended"
    :owner="placeText.contact(board.place)"
    :is-visit="board.isVisit"
    :is-work-at-risk="isWorkAtRisk"
    @shown="endShown"
    @retry="reconnect"
    @later="postpone"
  />
</template>
