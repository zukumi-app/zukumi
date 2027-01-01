<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { vTip } from '~/look/tip';
import { DragOut } from '~/toolbar/drag-out';
import PersonFigure from './PersonFigure.vue';
import { figuresInHeader, ownFirst } from './present';
import { usePersonName } from './use-person-name';

/** Who is here. A click opens the list of all, and every figure can be dragged onto the board. */
const { persons, own, isOpen, room } = defineProps<{
  /** Everybody, the own person first. */
  persons: readonly PersonRef[];
  own: Id;
  isOpen: boolean;
  /** CSS pixels the figures may take. */
  room: number;
}>();
const emit = defineEmits<{ open: []; drag: [person: Id, event: PointerEvent] }>();
const text = useText();
const personName = usePersonName();
const formats = useFormats();
/** By name, so that everybody keeps the place whoever comes first. */
const ordered = computed(() => ownFirst(persons, own, personName, formats.value));
const shown = computed(() => ordered.value.slice(0, figuresInHeader(persons.length, room)));
/** Without a figure. The name of the button says the number too, for people who control the page by voice. */
const rest = computed(() => persons.length - shown.value.length);
const dragOut = new DragOut<Id>((person, event) => {
  emit('drag', person, event);
});

function open(): void {
  if (!dragOut.hasDragged) emit('open');
}
</script>

<template>
  <button
    v-tip="{ text: text('people.here') }"
    type="button"
    class="flex min-h-10 items-start justify-center rounded-sm px-1 hover:bg-hover pointer-coarse:min-h-11 pointer-coarse:min-w-11"
    :aria-label="
      rest > 0
        ? text('people.openMany', { rest, count: persons.length })
        : text('people.openWithOwn', { count: persons.length })
    "
    :aria-expanded="isOpen"
    @click="open"
  >
    <span
      v-for="{ id, name, color, picture } in shown"
      :key="id"
      class="relative -ms-2.5 flex touch-none flex-col items-center select-none first:ms-0"
      v-bind="dragOut.listenersFor(id)"
    >
      <PersonFigure
        :id="id"
        :name="name"
        :color="color"
        :picture="picture"
        class="pointer-events-none h-8"
      />
      <span
        v-if="id === own"
        class="pointer-events-none relative z-1 -mt-3 h-4 rounded-sm bg-raised px-1 text-tiny leading-4 text-ink"
        aria-hidden="true"
      >
        {{ text('people.you') }}
      </span>
    </span>
    <span v-if="rest > 0" class="ms-1 self-center text-small text-ink-soft" aria-hidden="true">
      +{{ rest }}
    </span>
  </button>
</template>
