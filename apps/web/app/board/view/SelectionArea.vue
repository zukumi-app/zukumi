<script setup lang="ts">
import KindControls from '~/kinds/KindControls.vue';
import LaneChoice from '~/kinds/lanes/LaneChoice.vue';
import LabelChoice from '~/notes/LabelChoice.vue';
import ReactionChoice from '~/notes/ReactionChoice.vue';
import SelectionBar from '~/selection/SelectionBar.vue';
import VoteButtons from '~/votes/VoteButtons.vue';
import { useBoardAtSelection } from './at-selection';
import { useBoardBarRoom } from './bar-room';
import type { BoardCore } from './core';

/** What stands at the selected objects. */
const { core } = defineProps<{ core: BoardCore }>();
const { board, voting, votes } = toRefs(core.props);
const { host, obstacles, canvasSize } = core.elements;
const { menu, engineState } = core.state;
const chosenLine = computed(() => engineState.value?.chosenLine ?? null);
const { mayProtect } = core.habits;
const { mayEdit } = core.phase;
const { selected, boardView, shownDesk } = core.objects;
const { authorDisplay } = core.authorship;
const { writing } = core.writing;
const { pictures } = core.contents;
const { cropped, movable, isAnchored } = core.movable;
const { objectActions } = core.actions;
const { connecting, ballot } = core.connecting;
const { barBounds, gripBounds } = core.bar;
const { partsOfSelection, selectedAlone, selectedLined, barReach, selectedLine } =
  useBoardBarRoom(core);
const { objectWithBar, showsVotesOnly } = core.line;
const { GridGrip, LineButtons, TopicButtons } = core.parts;
const { clicked, pressed } = core.click;
const { selectionBar, obstaclesWithBar } = core.barPlace;
const { change } = core.undoing;
const { keepChoice } = core.choices;
const { layOutStack, sharePad, addAndWrite, gridGrip } = useBoardAtSelection(core);
const { canReact, reactions } = core.arranging;
const { ownId, closed } = core.pads;
const { act } = core.act;
</script>

<template>
  <SelectionBar
    v-if="barBounds && !showsVotesOnly"
    :ref="core.barPlace.selectionBar"
    :objects="selected"
    :bounds="barBounds"
    :parts="partsOfSelection"
    :reach="barReach"
    :line="selectedLine"
    :canvas="canvasSize"
    :obstacles="obstacles"
    :clicked="clicked"
    :pressed="pressed"
    :can-connect="connecting.canConnect.value"
    :is-read-only="!mayEdit"
    :may-protect="mayProtect"
    :is-anchored="movable.some((object) => isAnchored(object))"
    :offered="objectActions.offered.value"
    :is-part-chosen="chosenLine !== null"
    @change="change"
    @remember="keepChoice"
    @connect="connecting.point"
    @resume="writing.resume"
    @act="act"
    @more="menu = $event"
  >
    <template #notes="{ notes, side }">
      <LabelChoice
        v-if="mayEdit && shownDesk?.session && notes.length > 0"
        :notes="notes"
        :view="shownDesk.session.view"
        :side="side"
        @change="change"
      />
      <ReactionChoice
        v-if="canReact && selected[0] && selected.length === 1"
        :board="board.id"
        :note="selected[0].id"
        :reactions="reactions.byNote.value.get(selected[0].id)"
        :side="side"
        @toggle="reactions.toggle(selected[0].id, $event)"
      />
    </template>
    <template #place="{ object, side }">
      <LaneChoice
        v-if="boardView"
        :object="object"
        :view="boardView"
        :may-protect="mayProtect"
        :side="side"
        @change="change"
      />
    </template>
    <template #default="{ object, side }">
      <KindControls
        v-if="boardView"
        :object="object"
        :chosen-line="chosenLine"
        :view="boardView"
        :own="ownId"
        :closed-pads="closed"
        :may-protect="mayProtect"
        :side="side"
        :facts="{ votes, authorDisplay }"
        @change="change"
        @run="core.desk?.engine.run($event)"
        @lay-out="layOutStack(object.id)"
        @take="core.desk?.engine.run({ type: 'take_note' })"
        @share="sharePad(object)"
        @add="addAndWrite"
        @replace="object.kind === 'image' && pictures.replace(object)"
        @crop="cropped = object.kind === 'image' ? object : null"
      />
    </template>
  </SelectionBar>

  <TopicButtons
    v-if="selectedAlone?.kind === 'mindmap_node' && boardView && barBounds && shownDesk"
    :key="selectedAlone.id"
    :topic="selectedAlone"
    :view="boardView"
    :engine="shownDesk.engine"
    :bounds="barBounds"
    :canvas="canvasSize"
    :obstacles="obstaclesWithBar"
    @add="addAndWrite"
  />
  <LineButtons
    v-if="selectedLined && boardView && barBounds && shownDesk && host"
    :key="selectedLined.id"
    :object="selectedLined"
    :view="boardView"
    :may-protect="mayProtect"
    :host="host"
    :engine="shownDesk.engine"
    :bounds="barBounds"
    :canvas="canvasSize"
    :obstacles="obstaclesWithBar"
    @add="addAndWrite"
  />

  <GridGrip
    v-if="gripBounds"
    :bounds="gripBounds"
    :canvas="canvasSize"
    :obstacles="obstacles"
    :columns="gridGrip.columns.value"
    @arrange="gridGrip.arrange"
    @drag="gridGrip.drag"
    @step="gridGrip.step"
    @cancel="gridGrip.cancel"
  />

  <VoteButtons
    v-if="ballot.bounds.value && voting.own.value"
    :bounds="ballot.bounds.value"
    :canvas="canvasSize"
    :obstacles="obstacles"
    :own-bar="selectionBar?.rect ?? null"
    :given="ballot.given.value"
    :refusals="ballot.refusals()"
    :has-more="showsVotesOnly"
    @give="ballot.give"
    @more="objectWithBar = selected[0]?.id ?? null"
  />
</template>
