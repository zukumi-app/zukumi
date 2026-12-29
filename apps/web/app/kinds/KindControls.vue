<script setup lang="ts">
import type { Command, LineName } from '@zukumi/engine';
import type { BoardObject, DocumentView, Id, Operation, SortFacts } from '@zukumi/model';
import CardControls from './card/CardControls.vue';
import ImageControls from './image/ImageControls.vue';
import KanbanControls from './kanban/KanbanControls.vue';
import LanesControls from './lanes/LanesControls.vue';
import LinkCardControls from './link_card/LinkCardControls.vue';
import StackControls from './stack/StackControls.vue';
import MindmapControls from './mindmap_node/MindmapControls.vue';
import PadControls from './pad/PadControls.vue';
import TableControls from './table/TableControls.vue';

/** Controls that only one kind of object has, for a single one of them. */
const { object, chosenLine, view, own, closedPads, mayProtect, side, facts } = defineProps<{
  object: BoardObject;
  /** The row or column of a table that is meant instead of all of it. */
  chosenLine: LineName | null;
  view: DocumentView;
  own: Id;
  closedPads: ReadonlySet<Id>;
  mayProtect: boolean;
  side: 'top' | 'bottom';
  /** What notes can be sorted by. */
  facts: Pick<SortFacts, 'votes' | 'authorDisplay'>;
}>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  run: [command: Command];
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
    :chosen-line="chosenLine"
    :side="side"
    @change="emit('change', $event)"
    @run="emit('run', $event)"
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
    :view="view"
    :may-protect="mayProtect"
    :side="side"
    @change="emit('change', $event)"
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
    :view="view"
    :own="own"
    :side="side"
    :is-closed="closedPads.has(object.id)"
    @change="emit('change', $event)"
    @take="emit('take')"
    @share="emit('share')"
  />
</template>
