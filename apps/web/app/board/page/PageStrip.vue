<script setup lang="ts">
import FollowBar from '~/follow/FollowBar.vue';
import SummonsBar from '~/follow/SummonsBar.vue';
import PresentationBar from '~/presentation/PresentationBar.vue';
import RoundNext from '~/rounds/RoundNext.vue';
import VoteBar from '~/votes/VoteBar.vue';
import WorkshopStrip from '~/workshop/WorkshopStrip.vue';
import { can } from '@zukumi/model';
import { currentMe } from '~/session/session';
import { areTurnsOffered } from '~/turns/offered';
import type { LaserSwitch } from '~/board/view/types';
import type { PageCore } from './core';

/** What stands above the board while others are led. */
const { core, laser } = defineProps<{ core: PageCore; laser: LaserSwitch | null }>();
const { right, isVisit } = core.access;
const { boardView, workshopMenu } = core.view;
const {
  workshop,
  powers,
  gathering,
  round,
  incognito,
  voting,
  shownVote,
  hideResult,
  isRankingOpen,
  followed,
  missed,
  roundMoment,
  roundProgress,
  workshopState,
} = core.workshop;
const { presentation, fullScreen, presenter, isFull, personName } = core.presenting;
const { togglePanel } = core.panels;
const { sortRound } = core.people;
const { openRoundStart } = core.agenda;
const { rarePart } = core.later;
const withTexts = useAreaLoader();
// The strip says at once what everybody does, even before the part about the round is there.
const { RoundBar } = core.parts;
const TurnsBar = rarePart(withTexts(['turns'], () => import('~/turns/TurnsBar.vue')));
</script>

<template>
  <SummonsBar v-if="missed" :by="missed" @stay="gathering.stay" @join="gathering.join" />
  <PresentationBar
    v-if="presenter"
    :presentation="presentation"
    :is-full="isFull"
    :is-laser-on="laser === null ? null : laser.isOn"
    @laser="laser?.toggle()"
    @full="$event ? fullScreen.enter() : fullScreen.exit()"
    @notes="togglePanel('speaker')"
  />
  <RoundNext
    v-if="incognito && !roundMoment && powers.mayModerate"
    :may-control="powers.mayControl"
    :is-busy="round.isBusy.value"
    @sort="sortRound"
    @vote="workshopMenu?.prepareVote()"
    @again="openRoundStart()"
    @turn-off="round.turnOff(incognito.round)"
  />
  <FollowBar v-if="followed && !missed" :name="personName(followed)" @stop="gathering.stop" />
  <WorkshopStrip
    v-if="workshopState"
    :workshop="workshop"
    :may-control="powers.mayControl"
    :is-audible="currentMe?.preferences.timerSound ?? true"
    :is-counting="roundMoment !== null && roundMoment.phase !== 'running'"
  >
    <template v-if="roundMoment" #round>
      <RoundBar
        :moment="roundMoment"
        :progress="roundProgress"
        :frames-of="() => boardView?.frames() ?? []"
        :is-done="round.isDone.value"
        :may-write="can(right, 'edit_objects') && !isVisit"
        :may-control="powers.mayControl"
        :is-busy="round.isBusy.value"
        @done="round.tellDone"
        @continue="round.goOn"
      />
    </template>
  </WorkshopStrip>
  <TurnsBar
    v-if="areTurnsOffered && workshopState?.turns"
    :workshop="workshop"
    :turns="workshopState.turns"
    :own="currentMe?.person.id ?? null"
    :may-control="powers.mayControl"
  />
  <!-- A result waits until the presentation is over, the slides need the room. -->
  <VoteBar
    v-if="shownVote && (shownVote.result === null || !presenter)"
    :voting="voting"
    :clock="workshop.clock"
    :vote="shownVote"
    :may-control="powers.mayControl"
    @ranking="isRankingOpen = true"
    @hide="hideResult"
  />
</template>
