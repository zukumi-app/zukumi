<script setup lang="ts">
import {
  directionFor,
  type BoardObject,
  type Id,
  type MeasuredHeight,
  type Style,
} from '@zukumi/model';
import type { CellPlace } from '@zukumi/model/tables';
import { shownHeights } from '~/board/shown-heights';
import type { OneCaptionChange } from '~/connectors/caption-style';
import KindControls from '~/kinds/KindControls.vue';
import LaneChoice from '~/kinds/lanes/LaneChoice.vue';
import LabelChoice from '~/notes/LabelChoice.vue';
import ReactionChoice from '~/notes/ReactionChoice.vue';
import { styleCells } from '~/kinds/table/cell-style';
import { assigningByName } from '~/people/meant-people';
import type { BarAnchor } from '~/selection/bar-place';
import { ofKind, type CaptionChange } from '~/selection/properties';
import { recognizedLanguage } from '~/selection/recognized-language';
import SelectionBar from '~/selection/SelectionBar.vue';
import type { TextStyleChange, WordLookChange } from '~/selection/text-style';
import VoteButtons from '~/votes/VoteButtons.vue';
import { useBoardAtSelection } from './at-selection';
import { useBoardBarRoom } from './bar-room';
import type { BoardCore } from './core';

/** What stands at the selected objects. */
const { core } = defineProps<{ core: BoardCore }>();
const { board, voting, votes } = toRefs(core.props);
/** Everybody sees the same board, whatever language they read the rest in. */
const direction = computed(() => directionFor(board.value.language));
const { host, obstacles, canvasSize } = core.elements;
const { menu, engineState } = core.state;
const chosenLine = computed(() => engineState.value?.chosenLine ?? null);
const chosenCaption = computed(() => engineState.value?.chosenCaption ?? null);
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
/** Loaded with the first text that is chosen, not with the board. */
const WholeTextSize = core.later.rarePart(() => import('~/selection/WholeTextSize.vue'));
const withTexts = useAreaLoader();
const WholeTextStyle = core.later.rarePart(
  withTexts(['formatting'], () => import('~/selection/WholeTextStyle.vue')),
);
const CaptionBar = core.later.rarePart(
  withTexts(['formatting'], () => import('~/connectors/CaptionBar.vue')),
);
const { GridGrip, LineButtons, TopicButtons } = core.parts;
const { clicked, pressed } = core.click;
const { selectionBar, obstaclesWithBar } = core.barPlace;
const { change } = core.undoing;
const { keepChoice } = core.choices;
const { layOutStack, sharePad, addAndWrite, gridGrip } = useBoardAtSelection(core);
const { canReact, reactions } = core.arranging;
const { closed } = core.pads;
const { act } = core.act;
const heightOf: MeasuredHeight = (id) =>
  shownDesk.value === null || boardView.value === null
    ? undefined
    : shownHeights(shownDesk.value.engine, boardView.value)(id);

provide(recognizedLanguage, (id) => core.readings.languageOf(id));
provide(assigningByName, {
  isOffered: () => objectActions.offered.value.has('assign'),
  present: () => core.arranging.presentPeople.value,
  loadPeople: core.naming.loadNamedPeople,
  assign: core.holding.assign,
});

const captionStyles = () =>
  Promise.all([import('~/selection/whole-style'), import('~/connectors/caption-style')]);

/** The panel stays at its button, also while the board moves. */
function askBeside({ currentTarget: button }: MouseEvent, side: BarAnchor['side']): void {
  act({ type: 'assign' });
  const { assigning } = core.state;
  if (assigning.value === null || !(button instanceof HTMLElement)) return;
  assigning.value = { ...assigning.value, beside: { button, side } };
}

const shownSize = (object: BoardObject): number | null =>
  shownDesk.value?.engine.fontSizeOf(object) ?? null;

async function sizeWords(
  objects: readonly BoardObject[],
  to: { readonly fontSize: number | null } | { readonly by: 1 | -1 },
): Promise<void> {
  const session = shownDesk.value?.session;
  if (session === null || session === undefined) return;
  const { sizeWhole, withSteppedSizes, withWholeSize } = await import('~/selection/whole-size');
  await sizeWhole(
    session,
    objects.map(({ id }) => id),
    (current, textTools) =>
      'by' in to
        ? withSteppedSizes(current, { by: to.by, shownSize }, textTools)
        : withWholeSize(current, to.fontSize, textTools),
  );
}

async function styleWords(
  objects: readonly BoardObject[],
  look: WordLookChange | Style,
): Promise<void> {
  const session = shownDesk.value?.session;
  if (session === null || session === undefined) return;
  const { styleWhole } = await import('~/selection/whole-style');
  const ids = objects.map(({ id }) => id);
  await styleWhole(session, ids, look, mayProtect.value);
}

async function styleLines(lines: readonly BoardObject[], look: CaptionChange): Promise<void> {
  const session = shownDesk.value?.session;
  if (session === null || session === undefined) return;
  const [{ restyleAll, together }, { withCaptionsChanged }] = await captionStyles();
  const ids = lines.map(({ id }) => id);
  await restyleAll(session, ids, mayProtect.value, (current, withLook) =>
    together(ofKind(current, 'connector').map((line) => withCaptionsChanged(line, look, withLook))),
  );
}

async function styleCaption(line: Id, field: string, look: OneCaptionChange): Promise<void> {
  const session = shownDesk.value?.session;
  if (session === null || session === undefined) return;
  const [{ restyleAll, together }, { withCaptionChanged }] = await captionStyles();
  await restyleAll(session, [line], mayProtect.value, (current, withLook) =>
    together(
      ofKind(current, 'connector').map((each) => withCaptionChanged(each, field, look, withLook)),
    ),
  );
}

function styleTable(table: Id, cells: readonly CellPlace[], style: TextStyleChange): void {
  const session = shownDesk.value?.session;
  if (session !== null && session !== undefined) void styleCells(session, table, cells, style);
}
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
    :is-part-chosen="chosenLine !== null || chosenCaption !== null"
    @change="change"
    @dress="(objects, style) => void styleWords(objects, style)"
    @captions="(lines, change) => void styleLines(lines, change)"
    @try="core.desk?.engine.tryOut($event)"
    @remember="keepChoice"
    @connect="connecting.point"
    @resume="writing.resume"
    @chosen="core.room.barFocus.onClick"
    @act="act"
    @assign="askBeside"
    @more="menu = $event"
  >
    <template #labels="{ objects, side }">
      <LabelChoice
        v-if="shownDesk?.session"
        :objects="objects"
        :view="shownDesk.session.view"
        :side="side"
        @change="change"
      />
    </template>
    <template #notes="{ side }">
      <ReactionChoice
        v-if="canReact && selected[0] && selected.length === 1"
        :board="board.id"
        :note="selected[0].id"
        :reactions="reactions.byNote.value.get(selected[0].id)"
        :side="side"
        @toggle="reactions.toggle(selected[0].id, $event)"
      />
    </template>
    <template #size="{ objects, side }">
      <WholeTextSize
        :objects="objects"
        :side="side"
        :shown-size="shownSize"
        @choose="void sizeWords(objects, { fontSize: $event })"
        @step="void sizeWords(objects, { by: $event })"
      />
    </template>
    <template #style="{ objects, side }">
      <WholeTextStyle :objects="objects" :side="side" @change="void styleWords(objects, $event)" />
    </template>
    <template #place="{ object, side }">
      <LaneChoice
        v-if="boardView"
        :object="object"
        :view="boardView"
        :height-of="heightOf"
        :may-protect="mayProtect"
        :side="side"
        @change="change"
      />
    </template>
    <template #default="{ object, side }">
      <CaptionBar
        v-if="object.kind === 'connector' && chosenCaption"
        :connector="object"
        :field="chosenCaption"
        :side="side"
        @change="void styleCaption(object.id, chosenCaption, $event)"
        @add="act({ type: 'add_caption' })"
      />
      <KindControls
        v-else-if="boardView"
        :object="object"
        :direction="direction"
        :chosen-line="chosenLine"
        :view="boardView"
        :height-of="heightOf"
        :closed-pads="closed"
        :may-protect="mayProtect"
        :side="side"
        :facts="{ votes, authorDisplay }"
        @change="change"
        @run="core.desk?.engine.run($event)"
        @style="(cells, change) => styleTable(object.id, cells, change)"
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
    :direction="direction"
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
