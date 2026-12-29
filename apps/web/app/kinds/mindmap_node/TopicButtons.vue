<script setup lang="ts">
import type { Engine } from '@zukumi/engine';
import type { DocumentView, Id, ObjectOf, Operation, Point, Rect } from '@zukumi/model';
import type { Size } from '~/selection/bar-place';
import PlusButton from '../PlusButton.vue';
import { usePlusSize } from '../use-plus-size';
import { addChild, growingSides, topicsOf, type Side } from './mindmap-operations';
import { placeTopicButton } from './topic-button';

/** Lets a mind map grow right where the next topic will be. */
const { topic, view, engine, bounds, canvas, obstacles } = defineProps<{
  topic: ObjectOf<'mindmap_node'>;
  view: DocumentView;
  engine: Engine;
  bounds: Rect;
  canvas: Size;
  obstacles: readonly Rect[];
}>();
const emit = defineEmits<{ add: [operations: readonly Operation[], object: Id] }>();
const text = useText();
const size = usePlusSize();

const buttons = computed(() => {
  const sides = growingSides(topic, view);
  const isFree = (at: Point, reach: number): boolean => engine.isFreeBeside(topic.id, at, reach);
  const room = { size: size.value, canvas, obstacles: [...obstacles, ...topics.value], isFree };
  return sides.flatMap((side) => {
    const place = placeTopicButton(bounds, side, room);
    const label = text(sides.length === 1 ? 'mindmap.child' : `mindmap.childOn.${side}`);
    return place === null ? [] : { side, label, ...place };
  });
});
/** The next topics on the canvas. */
const topics = computed(() => {
  const own = engine.bounds(topic.id);
  if (own === null) return [];
  const zoom = bounds.width / own.width;
  return topicsOf(topic.id, view).flatMap(({ id }) => {
    const rect = topic.props.collapsed ? null : engine.bounds(id);
    if (rect === null) return [];
    const { width, height } = rect;
    const [x, y] = [bounds.x + (rect.x - own.x) * zoom, bounds.y + (rect.y - own.y) * zoom];
    return { x, y, width: width * zoom, height: height * zoom };
  });
});

function add(side: Side): void {
  const id = crypto.randomUUID();
  emit('add', addChild(topic, id, view, side), id);
}
</script>

<template>
  <div
    v-for="{ side, label, x, y } in buttons"
    :key="side"
    class="pointer-events-none absolute"
    :style="{ left: `${x}px`, top: `${y}px` }"
  >
    <PlusButton :label="label" :size="size" @add="add(side)" />
  </div>
</template>
