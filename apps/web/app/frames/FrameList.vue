<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { DocumentView, Id, Operation } from '@zukumi/model';
import { announce } from '~/announce/announcer';
import { shortTextOr } from '~/announce/describe-change';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import PanelHead from '~/look/PanelHead.vue';
import PreviewPicture from '~/overview/PreviewPicture.vue';
import { DragOut } from '~/toolbar/drag-out';
import { framesInOrder } from './frame-order';
import { contentOf, indexAt, moveFrame } from './frame-moves';
import { FramePictures, mostObjects } from './frame-pictures';

/** All frames in their order, which is also that of a presentation. */
const { view, selected, isReadOnly } = defineProps<{
  view: DocumentView;
  selected: readonly Id[];
  isReadOnly: boolean;
}>();
const emit = defineEmits<{
  show: [frame: Id];
  change: [operations: Operation[]];
  add: [];
  close: [];
}>();

const text = useText();
const list = useTemplateRef<HTMLElement>('list');

const pictures = new FramePictures();
const objects = computed(() => [...view.ids()].flatMap((id) => view.get(id) ?? []));
const frames = computed(() => framesInOrder(objects.value));
const entries = computed(() => {
  const byHolder = Map.groupBy(objects.value, ({ props }) => props.parent);
  return frames.value.map((frame) => ({
    id: frame.id,
    title: shortTextOr(frame, text('frames.untitled')),
    picture: pictures.of(frame, contentOf(frame.id, byHolder, mostObjects)),
  }));
});

function move(from: number, to: number): void {
  const operations = moveFrame(frames.value, from, to);
  const title = entries.value[from]?.title;
  if (operations.length === 0 || title === undefined) return;
  emit('change', operations);
  announce(text('frames.moved', { title, place: to + 1, count: frames.value.length }));
}

function menuFor(index: number): DropdownMenuItem[] {
  const last = frames.value.length - 1;
  const entry = (
    name: 'first' | 'earlier' | 'later' | 'last',
    to: number,
    disabled: boolean,
  ): DropdownMenuItem => ({
    label: text(`frames.${name}`),
    disabled,
    onSelect: () => {
      move(index, to);
    },
  });
  return [
    entry('earlier', index - 1, index === 0),
    entry('later', index + 1, index === last),
    entry('first', 0, index === 0),
    entry('last', last, index === last),
  ];
}

/** The frame in the hand, and the gap it would go to. */
const dragged = shallowRef<{ readonly frame: Id; readonly gap: number } | null>(null);
const placeOf = (frame: Id): number => entries.value.findIndex(({ id }) => id === frame);
const dragOut = new DragOut<Id>((frame, event) => {
  list.value?.setPointerCapture(event.pointerId);
  dragged.value = { frame, gap: placeOf(frame) };
});

function listenersFor(frame: Id): object {
  if (isReadOnly) return {};
  const { onPointerdown, ...others } = dragOut.listenersFor(frame);
  return {
    ...others,
    onPointerdown: (event: PointerEvent) => {
      // A finger scrolls the list, there the menu does the same.
      if (event.pointerType !== 'touch') onPointerdown(event);
    },
  };
}

function follow({ clientY }: PointerEvent): void {
  if (dragged.value === null || list.value === null) return;
  const boxes = [...list.value.children].map((item) => item.getBoundingClientRect());
  dragged.value = { ...dragged.value, gap: indexAt(clientY, boxes) };
}

function drop(): void {
  if (dragged.value === null) return;
  const { frame, gap } = dragged.value;
  dragged.value = null;
  // Others may have changed the list since the frame was taken.
  const from = placeOf(frame);
  // The gaps behind the frame move up once it is taken out.
  move(from, gap > from ? gap - 1 : gap);
}

function show(frame: Id): void {
  if (!dragOut.hasDragged) emit('show', frame);
}
</script>

<template>
  <section
    :aria-label="text('frames.label')"
    class="floating flex max-h-full min-h-0 flex-col gap-3 px-4 pt-3 pb-4"
    data-area="panel"
    @keydown.esc.stop="emit('close')"
  >
    <PanelHead :title="text('frames.label')" @close="emit('close')" />
    <template v-if="entries.length === 0">
      <p>{{ text('frames.none') }}</p>
      <div v-if="!isReadOnly">
        <UButton :label="text('frames.add')" @click="emit('add')" />
      </div>
    </template>
    <ol
      v-else
      ref="list"
      class="-mx-2 flex min-h-0 flex-col overflow-y-auto px-2"
      @pointermove="follow"
      @pointerup="drop"
      @pointercancel="dragged = null"
    >
      <li
        v-for="({ id, title, picture }, index) in entries"
        :key="id"
        class="entry flex items-center gap-2 py-1"
        :class="{
          'opacity-50': dragged?.frame === id,
          before: dragged?.gap === index,
          after: dragged?.gap === entries.length && index === entries.length - 1,
        }"
      >
        <button
          type="button"
          class="flex min-w-0 flex-1 touch-pan-y items-center gap-3 rounded-sm p-1 text-start select-none hover:bg-hover aria-current:bg-active aria-current:text-on-active"
          :aria-current="selected.includes(id) || undefined"
          v-bind="listenersFor(id)"
          @click="show(id)"
        >
          <span class="w-5 shrink-0 text-end text-small tabular-nums">{{ index + 1 }}</span>
          <span class="picture shrink-0 overflow-hidden rounded-frame bg-canvas">
            <PreviewPicture :picture="picture" />
          </span>
          <span class="truncate text-small"
            ><bdi>{{ title }}</bdi></span
          >
        </button>
        <UDropdownMenu v-if="!isReadOnly" :items="menuFor(index)">
          <BarButton :label="text('frames.order', { title })"><AppIcon name="more" /></BarButton>
        </UDropdownMenu>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.picture {
  border: 1px solid var(--zk-color-frame-line);
  block-size: 54px;
  inline-size: 96px;
}

/* Marks the gap the frame would go to. */
.entry {
  border-block: 2px solid transparent;
}

.entry.before {
  border-block-start-color: var(--zk-color-focus);
}

.entry.after {
  border-block-end-color: var(--zk-color-focus);
}
</style>
