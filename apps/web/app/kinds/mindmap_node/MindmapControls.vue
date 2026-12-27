<script setup lang="ts">
import type { DocumentView, Id, ObjectOf, Operation } from '@zukumi/model';
import { shortText } from '~/announce/describe-change';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import {
  addChild,
  addSibling,
  branchTargets,
  canChangeSide,
  changeSide,
  hangOn,
  shiftTopic,
  topicsOf,
} from './mindmap-operations';

/** Lets a mind map grow and changes how its topics hang together, without dragging. */
const { topic, view, side } = defineProps<{
  topic: ObjectOf<'mindmap_node'>;
  view: DocumentView;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  /** A new topic, to be written at once. */
  add: [operations: Operation[], topic: Id];
}>();
const text = useText();

const isRoot = computed(() => topic.props.branch === null);
const hasTopics = computed(() => topicsOf(topic.id, view).length > 0);
const targets = computed(() =>
  branchTargets(topic, view).map((target) => ({
    value: target.id,
    label: shortText(target) || text('board.describe.empty'),
  })),
);

function add(create: typeof addChild): void {
  const id = crypto.randomUUID();
  emit('add', create(topic, id, view), id);
}

function shift(by: -1 | 1): void {
  const operation = shiftTopic(topic, by, view);
  if (operation !== null) emit('change', [operation]);
}

function hang(target: Id): void {
  const object = view.get(target);
  if (object?.kind === 'mindmap_node') emit('change', [hangOn(topic, object, view)]);
}

function setCollapsed(collapsed: boolean): void {
  emit('change', [{ op: 'set', object: topic.id, props: { collapsed } }]);
}
</script>

<template>
  <BarButton :label="text('mindmap.child')" @click="add(addChild)">
    <AppIcon name="topicChild" />
  </BarButton>
  <BarButton v-if="!isRoot" :label="text('mindmap.sibling')" @click="add(addSibling)">
    <AppIcon name="topicSibling" />
  </BarButton>
  <BarButton
    v-if="hasTopics"
    :label="text(topic.props.collapsed ? 'mindmap.expand' : 'mindmap.collapse')"
    @click="setCollapsed(!topic.props.collapsed)"
  >
    <AppIcon :name="topic.props.collapsed ? 'add' : 'minus'" />
  </BarButton>
  <BarPopover v-if="!isRoot" :side="side" :label="text('mindmap.arrange')">
    <template #button><AppIcon name="move" /></template>
    <UFormField :label="text('mindmap.hangOn')">
      <USelectMenu
        class="w-56"
        value-key="value"
        :items="targets"
        :search-input="{ placeholder: text('move.search') }"
        :model-value="undefined"
        @update:model-value="hang"
      />
    </UFormField>
    <div class="flex gap-1">
      <BarButton :label="text('table.rows.back')" @click="shift(-1)">
        <AppIcon name="arrow" class="-rotate-90" />
      </BarButton>
      <BarButton :label="text('table.rows.forth')" @click="shift(1)">
        <AppIcon name="arrow" class="rotate-90" />
      </BarButton>
      <UButton
        v-if="canChangeSide(topic, view)"
        color="neutral"
        variant="ghost"
        :label="text('mindmap.otherSide')"
        @click="emit('change', [changeSide(topic)])"
      />
    </div>
  </BarPopover>
</template>
