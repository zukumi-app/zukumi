<script setup lang="ts">
import { can } from '@zukumi/model';
import BoardHeader from '~/board/BoardHeader.vue';
import CommentsButton from '~/comments/CommentsButton.vue';
import PageHeader from '~/look/PageHeader.vue';
import { currentMe } from '~/session/session';
import { areTurnsOffered } from '~/turns/offered';
import { PageCore } from '~/board/page/core';
import PageCard from '~/board/page/PageCard.vue';
import PageProblem from '~/board/page/PageProblem.vue';
import { useLaterParts } from '~/loading/use-later-parts';

defineOptions({ name: 'BoardPage' });

definePageMeta({
  areas: ['board'],
  laterAreas: ['boardParts', 'comments', 'notes', 'objects', 'rounds', 'workshop'],
});

const core = new PageCore(useLaterParts());
// The overview does without the canvas and everything around it.
const BoardView = defineAsyncComponent({
  loader: () => import('~/board/BoardView.vue'),
  onError: (error, _retry, fail) => {
    core.isViewMissing = true;
    problem.value = error;
    fail();
  },
});
const { text } = core.base;
const {
  board,
  session,
  problem,
  earlyKeys,
  areSettingsOpen,
  isSharing,
  isUnsavedOpen,
  isHelpOpen,
  exporting,
  isClosing,
  ending,
} = core.opened;
const { right, isVisit } = core.access;
const { boardView, roundPlaces } = core.view;
const {
  workshop,
  powers,
  gathering,
  round,
  incognito,
  voting,
  shownVote,
  isIncognito,
  roundMoment,
  workshopState,
  missed,
  followed,
  isAgendaOpen,
  isNamingFacilitators,
  isRankingOpen,
} = core.workshop;
const { presentation, slides, slide, isFull, presenter } = core.presenting;
const { boardDialog, isFileOpen, isSavingTemplate } = core.dialogs;
const { comments, whenThere, unread, openReports, reportedComment } = core.talk;
const { panel, isSearchOpen, isFrameListOpen, isOutlineOpen, togglePanel } = core.panels;
const { act } = core.menu;
const { receiveWorkshop, receiveTalk } = core.receiving;
const { votes, mayStartRound } = core.people;
const { openRoundStart } = core.agenda;
const { goOn } = core.exits;
const { refresh } = core.loading;
const { changesUnderWay, change } = core.saving;
const { withChoice } = core.favorite;
const { WorkshopMenu, PageStrip, PagePanel, PageDialogs } = core.parts;
const hasStrip = computed(
  () =>
    missed.value !== null ||
    presenter.value !== null ||
    incognito.value !== null ||
    followed.value !== null ||
    workshopState.value !== null ||
    shownVote.value !== null,
);
const hasDialog = computed(
  () =>
    isAgendaOpen.value ||
    isNamingFacilitators.value ||
    isRankingOpen.value ||
    roundPlaces.value !== null ||
    isSavingTemplate.value ||
    boardDialog.value !== null ||
    isFileOpen.value ||
    reportedComment.value !== null ||
    isSharing.value ||
    areSettingsOpen.value,
);
</script>

<template>
  <!-- A reload waits for the mark, because these texts would be gone. -->
  <div
    class="board-page flex h-dvh flex-col overflow-hidden"
    :class="{ full: isFull }"
    :data-unsent="comments?.hasUnsent.value ? '' : undefined"
  >
    <!-- The menu of the browser would print the page, bars and all, but without what is on the canvas. -->
    <p class="print-hint">{{ text('board.printHint') }}</p>
    <template v-if="board && !problem">
      <!--
        The first stop of the page, for everybody who cannot use the canvas. Safari leaves out buttons
        without an explicit place in the order.
      -->
      <button
        type="button"
        tabindex="0"
        class="floating absolute top-2 left-2 z-50 min-h-11 px-4 text-label not-focus:sr-only"
        @click="isOutlineOpen = true"
      >
        {{ text('commands.outline') }}
      </button>
      <BoardHeader
        :board="withChoice(board)"
        :right="right"
        :session="session"
        :unread="unread"
        :may-change="can(right, 'change_board') && !board.isVisit"
        :may-share="can(right, 'manage_access') || board.isVisit"
        :is-settled="workshopState !== null"
        :is-saving="changesUnderWay > 0"
        :is-outline-open="isOutlineOpen"
        :is-search-open="isSearchOpen"
        :are-people-open="panel === 'people'"
        :may-follow="!isIncognito"
        @drag-person="(person, event) => boardView?.placing()?.drag(person, event)"
        @rename="change({ name: $event })"
        @act="act"
        @unsaved="isUnsavedOpen = true"
        @follow="gathering.follow"
      >
        <template #comments>
          <CommentsButton
            class="max-sm:hidden"
            :unread="unread"
            :is-open="panel === 'comments'"
            @toggle="togglePanel('comments')"
          />
        </template>
        <template #workshop="{ present }">
          <WorkshopMenu
            v-if="workshopState && currentMe && powers.mayModerate"
            :ref="core.view.workshopMenu"
            :workshop="workshop"
            :own="currentMe.person.id"
            :state="workshopState"
            :powers="powers"
            :present="present"
            :voting="voting"
            :reports="openReports"
            :frames-of="() => boardView?.frames() ?? []"
            :may-name="can(right, 'manage_access') && !isVisit"
            :may-hide="mayStartRound"
            :offers-turns="areTurnsOffered"
            :presentation="presentation"
            :has-slides="slides.length > 0"
            @leave="goOn"
          />
        </template>
      </BoardHeader>
      <main class="flex min-h-0 flex-1 flex-col">
        <BoardView
          :ref="core.view.boardView"
          v-model:unsaved="isUnsavedOpen"
          v-model:help="isHelpOpen"
          v-model:exporting="exporting"
          v-model:closing="isClosing"
          v-model:frame-list="isFrameListOpen"
          v-model:outline="isOutlineOpen"
          v-model:searching="isSearchOpen"
          :board="board"
          :clock="workshop.clock"
          :early-keys="earlyKeys"
          :voting="voting"
          :is-result-shown="shownVote !== null"
          :pins="comments?.pins.value ?? []"
          :may-comment="can(right, 'comment')"
          :round="roundMoment"
          :incognito="incognito"
          :is-moderating="
            currentMe !== null && workshopState?.moderator?.person.id === currentMe.person.id
          "
          :phase-tools="workshopState?.tools ?? null"
          :leads-round="powers.mayControl"
          :may-start-round="mayStartRound"
          :may-hide="powers.mayModerate"
          :add-late="round.addLate"
          :votes="votes"
          :finish-workshop="() => ending.attempt(() => workshop.finish())"
          :has-history="can(right, 'see_history')"
          :slide="slide"
          :is-full="isFull"
          @hide="openRoundStart()"
          @strayed="presentation.strayed"
          @turn="presentation.turn"
          @talk="receiveTalk"
          @comment="(place) => whenThere((comments) => comments.begin(place))"
          @pin="comments?.press($event)"
          @session="session = $event"
          @workshop="receiveWorkshop"
          @changed="refresh"
          @failed="problem = $event"
          @start="change({ startView: $event })"
          @settings="areSettingsOpen = true"
          @allow-assigning="change({ allowsAssigning: true })"
        >
          <template #strip="{ laser }">
            <PageStrip v-if="hasStrip" :core="core" :laser="laser" />
          </template>
          <template #panel>
            <PagePanel v-if="panel !== null" :core="core" :board="board" />
          </template>
          <template #card="{ tipOf, area }">
            <PageCard :core="core" :board="board" :tip-of="tipOf" :area="area" />
          </template>
        </BoardView>
      </main>
      <PageDialogs v-if="hasDialog" :core="core" :board="board" />
    </template>
    <template v-else>
      <PageHeader />
      <main class="relative grid flex-1 place-items-center bg-canvas p-6">
        <PageProblem :core="core" />
      </main>
    </template>
  </div>
</template>

<style scoped>
.print-hint {
  display: none;
}

@media print {
  .board-page > :not(.print-hint) {
    display: none;
  }

  .print-hint {
    display: block;
  }
}

/* What remains is the board, the slide and what tells how to go on. */
.full
  :deep([data-area]:not([data-area='canvas'], [data-area='presentation'], [data-area='notice'])) {
  display: none;
}
</style>
