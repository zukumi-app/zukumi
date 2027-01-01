<script setup lang="ts">
import type { Command, LineName } from '@zukumi/engine';
import {
  withFirstColumnKept,
  type BoardObject,
  type Direction,
  type DocumentView,
  type Id,
  type MeasuredHeight,
  type Operation,
  type SortFacts,
} from '@zukumi/model';
import type { CellPlace } from '@zukumi/model/tables';
import CardControls from './card/CardControls.vue';
import ImageControls from './image/ImageControls.vue';
import KanbanControls from './kanban/KanbanControls.vue';
import LanesControls from './lanes/LanesControls.vue';
import LinkCardControls from './link_card/LinkCardControls.vue';
import StackControls from './stack/StackControls.vue';
import MindmapControls from './mindmap_node/MindmapControls.vue';
import PadControls from './pad/PadControls.vue';
import type { TextStyleChange } from '~/selection/text-style';
import TableControls from './table/TableControls.vue';

/** Controls that only one kind of object has, for a single one of them. */
const { object, direction, chosenLine, view, heightOf, closedPads, mayProtect, side, facts } =
  defineProps<{
    object: BoardObject;
    /** Of the language of the board. */
    direction: Direction;
    /** The row or column of a table that is meant instead of all of it. */
    chosenLine: LineName | null;
    view: DocumentView;
    /** As the canvas shows it. */
    heightOf: MeasuredHeight;
    closedPads: ReadonlySet<Id>;
    mayProtect: boolean;
    side: 'top' | 'bottom';
    /** What notes can be sorted by. */
    facts: Pick<SortFacts, 'votes' | 'authorDisplay'>;
  }>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  run: [command: Command];
  /** The text of some cells of a table is to look different. */
  style: [cells: readonly CellPlace[], change: TextStyleChange];
  /** The operations create an object to go on writing in. */
  add: [operations: Operation[], object: Id];
  replace: [];
  crop: [];
  /** Notes of a stack go side by side on free places. */
  layOut: [];
  /** A note from the pad. */
  take: [];
  /** A pad like this one for everybody. */
  share: [];
}>();

function changeLines(operations: Operation[]): void {
  emit(
    'change',
    withFirstColumnKept(operations, (id) => view.get(id), direction),
  );
}
</script>

<template>
  <ImageControls
    v-if="object.kind === 'image'"
    :key="object.id"
    :image="object"
    :side="side"
    @change="emit('change', $event)"
    @replace="emit('replace')"
    @crop="emit('crop')"
  />
  <LinkCardControls
    v-else-if="object.kind === 'link_card'"
    :key="object.id"
    :card="object"
    :side="side"
    @change="emit('change', $event)"
  />
  <TableControls
    v-else-if="object.kind === 'table'"
    :key="object.id"
    :table="object"
    :direction="direction"
    :chosen-line="chosenLine"
    :side="side"
    @change="changeLines"
    @run="emit('run', $event)"
    @style="(cells, change) => emit('style', cells, change)"
  />
  <CardControls
    v-else-if="object.kind === 'card'"
    :key="object.id"
    :card="object"
    :view="view"
    :side="side"
    @change="emit('change', $event)"
    @add="(operations, below) => emit('add', operations, below)"
  />
  <KanbanControls
    v-else-if="object.kind === 'kanban'"
    :kanban="object"
    :direction="direction"
    :view="view"
    :may-protect="mayProtect"
    :side="side"
    @change="changeLines"
    @add="(operations, card) => emit('add', operations, card)"
  />
  <MindmapControls
    v-else-if="object.kind === 'mindmap_node'"
    :topic="object"
    :view="view"
    :side="side"
    @change="emit('change', $event)"
    @add="(operations, topic) => emit('add', operations, topic)"
  />
  <LanesControls
    v-else-if="object.kind === 'lanes'"
    :lanes="object"
    :view="view"
    :height-of="heightOf"
    :may-protect="mayProtect"
    :side="side"
    @change="emit('change', $event)"
  />
  <StackControls
    v-else-if="object.kind === 'stack'"
    :stack="object"
    :view="view"
    :side="side"
    :facts="facts"
    @change="emit('change', $event)"
    @lay-out="emit('layOut')"
  />
  <PadControls
    v-else-if="object.kind === 'pad'"
    :pad="object"
    :side="side"
    :is-closed="closedPads.has(object.id)"
    @change="emit('change', $event)"
    @take="emit('take')"
    @share="emit('share')"
  />
</template>
