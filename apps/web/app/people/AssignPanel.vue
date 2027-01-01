<script setup lang="ts">
import { assigneesOf, limits, type Assignable, type Id, type Point } from '@zukumi/model';
import type { PeopleOnBoard, PersonRef } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import type { BarAnchor } from '~/selection/bar-place';
import { panelOffset, useRoomySide } from '~/selection/roomy-side';
import { useRovingFocus } from '~/look/roving-focus';
import { vTip } from '~/look/tip';
import {
  areFree,
  eachOnce,
  isInCharge,
  isMixed,
  isRefused,
  peopleToChoose,
  shareOf,
  suggestedPeople,
  type Share,
} from './changing-assignee';
import PeopleFinder from './PeopleFinder.vue';
import PersonFigure from './PersonFigure.vue';
import { mostAtOnce, ownFirst } from './present';
import { usePersonName, useShortName } from './use-person-name';

/**
 * Who takes care of notes and cards. One click adds somebody, a second one takes them off. It stays
 * open, because there can be several.
 */
const { at, beside, objects, own, present, known, recent, counts, loadPeople } = defineProps<{
  at: Point;
  /** The button that has asked for it, if there is one. */
  beside: BarAnchor | null;
  objects: readonly Assignable[];
  own: Id;
  /** Everybody who is here, the own person first. */
  present: readonly PersonRef[];
  /** What is known about the people of the board until the answer is there. */
  known: PeopleOnBoard;
  /** Whom the person has chosen before, the last one first. */
  recent: readonly Id[];
  /** How much each person takes care of already. */
  counts: ReadonlyMap<Id, number>;
  loadPeople: () => Promise<PeopleOnBoard>;
}>();
const emit = defineEmits<{
  assign: [person: Id];
  /** Everybody without a person. */
  release: [person: Id | null];
  /** The person goes on with more notes. */
  hold: [person: Id];
  close: [];
}>();
const text = useText();
const formats = useFormats();
const panel = useTemplateRef<HTMLElement>('panel');
const side = useRoomySide(
  () => panel.value,
  () => beside?.button ?? null,
  () => beside?.side ?? 'bottom',
);
/** At its button like all panels of the bar, never over the header. */
const content = computed(() => ({
  onCloseAutoFocus: (event: Event) => {
    event.preventDefault();
  },
  ...(beside === null
    ? { align: 'start' as const, side: 'bottom' as const, sideOffset: 8 }
    : {
        side: side.value,
        sideOffset: panelOffset,
        collisionBoundary: document.querySelector('[data-area="canvas"]'),
        updatePositionStrategy: 'always' as const,
      }),
}));
/** The bar goes when its object leaves the view or is locked. The panel would stand nowhere then. */
const withoutButton = new MutationObserver(() => {
  if (beside?.button.isConnected === false) emit('close');
});
onMounted(() => {
  if (beside !== null) withoutButton.observe(document.body, { childList: true, subtree: true });
});
onBeforeUnmount(() => {
  withoutButton.disconnect();
});
const personName = usePersonName();
const shortName = useShortName();
const row = useTemplateRef<HTMLElement>('row');
const roving = useRovingFocus(row);

/** Besides the own person, once the row cannot show everybody. */
const suggestedCount = mostAtOnce - 1;

const onBoard = shallowRef<PeopleOnBoard>(known);
const people = computed(() => peopleToChoose(objects, present, onBoard.value));
const everybody = computed(() =>
  ownFirst([...people.value.here, ...people.value.away], own, personName, formats.value),
);
const away = computed(() => new Set(people.value.away.map(({ id }) => id)));
const hasMany = computed(() => everybody.value.length > mostAtOnce);

/** Stay where they are for as long as the row is open. */
const suggested = shallowRef<readonly PersonRef[]>([]);
function suggest(): void {
  const others = everybody.value.filter(({ id }) => id !== own);
  suggested.value = suggestedPeople(others, {
    count: suggestedCount,
    recent,
    counts,
    shown: suggested.value,
  });
}
suggest();
void loadPeople()
  .then((loaded) => {
    onBoard.value = loaded;
    suggest();
  })
  // Whoever is here can be chosen without the list.
  .catch(() => undefined);

const choiceClass =
  'flex min-h-15 w-16 flex-col items-center gap-0.5 rounded-sm border border-transparent px-0.5 py-1 hover:bg-hover aria-disabled:opacity-50 aria-pressed:bg-active aria-pressed:text-on-active aria-[pressed=mixed]:border-dashed aria-[pressed=mixed]:border-edge';
const pressed = { all: true, some: 'mixed', none: false } as const satisfies Record<Share, unknown>;

/** Of how many of the objects each person takes care. */
const shares = computed(
  () => new Map(everybody.value.map(({ id }) => [id, shareOf(id, objects)] as const)),
);
const isFull = computed(() =>
  objects.some((object) => assigneesOf(object).length >= limits.assigneesPerObject),
);
/** Whoever was taken off stays in reach, so that nothing moves under the pointer. */
const everInCharge = shallowRef<ReadonlySet<Id>>(new Set());
watch(
  () => objects.flatMap(assigneesOf),
  (ids) => {
    everInCharge.value = new Set([...everInCharge.value, ...ids]);
  },
  { immediate: true },
);
const shown = computed(() => {
  if (!hasMany.value) return everybody.value;
  const self = everybody.value.filter(({ id }) => id === own);
  // A click has to be able to take back what is given.
  const inCharge = everybody.value.filter(({ id }) => everInCharge.value.has(id));
  return eachOnce([...self, ...suggested.value, ...inCharge]);
});

/** Null while the row is shown. */
const begun = shallowRef<string | null>(null);

/** Whoever begins to type looks for a name, wherever the focus is in the row. */
function onKeydown(event: KeyboardEvent): void {
  const { key, ctrlKey, metaKey, altKey } = event;
  if (key === 'Escape') {
    // A tooltip on the focused figure would otherwise take it.
    event.preventDefault();
    emit('close');
    return;
  }
  if (begun.value !== null) return;
  const isCharacter = key.length === 1 && key !== ' ' && !ctrlKey && !metaKey && !altKey;
  if (!isCharacter && key !== 'Dead') return;
  event.preventDefault();
  begun.value = isCharacter ? key : '';
}

function choose(person: Id | null, { shiftKey }: KeyboardEvent | MouseEvent): void {
  if (person === null) emit('release', null);
  else if (shiftKey) {
    emit('assign', person);
    emit('hold', person);
    emit('close');
  } else if (isInCharge(person, objects)) emit('release', person);
  else if (!isRefused(person, objects)) emit('assign', person);
}

function shownName(person: PersonRef): string {
  if (person.id === own) return text('assign.self');
  return shortName(person, everybody.value);
}

/** Has to contain what stands on the button, which a shortened name of a guest does not. */
function spokenName(person: PersonRef): string {
  const [short, name] = [shownName(person), personName(person)];
  return person.id !== own && name.includes(short) ? name : text('assign.named', { short, name });
}
</script>

<template>
  <UPopover open :reference="beside?.button" :content="content" @update:open="emit('close')">
    <!-- Gives the panel its place and its name. -->
    <span
      class="absolute size-px overflow-hidden"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      aria-hidden="true"
      >{{ text('assign.label') }}</span
    >
    <template #content>
      <div
        ref="panel"
        class="flex max-h-(--reka-popover-content-available-height) w-70 flex-col gap-2 overflow-y-auto p-2"
        @keydown="onKeydown"
      >
        <p v-if="isMixed(objects)" class="px-1 text-small text-ink-soft">
          {{ text('assign.mixed') }}
        </p>
        <PeopleFinder
          v-if="begun !== null"
          :people="people"
          :own="own"
          :counts="counts"
          :shares="shares"
          :is-free="areFree(objects)"
          :begun="begun"
          @choose="choose"
        />
        <div
          v-else
          ref="row"
          role="group"
          :aria-label="text('assign.label')"
          class="flex flex-wrap gap-0.5"
          @keydown="roving.onKeydown"
          @focusin="roving.onFocusin"
        >
          <button
            v-for="person in shown"
            :key="person.id"
            v-tip="{ text: personName(person) }"
            type="button"
            :class="choiceClass"
            :aria-label="spokenName(person)"
            :aria-pressed="pressed[shareOf(person.id, objects)]"
            :aria-disabled="isRefused(person.id, objects) || undefined"
            @click="choose(person.id, $event)"
          >
            <PersonFigure
              :id="person.id"
              :name="person.name"
              :color="person.color"
              :picture="person.picture"
              :is-away="away.has(person.id)"
              class="h-8"
            />
            <span class="line-clamp-2 max-w-full text-small break-words">{{
              shownName(person)
            }}</span>
          </button>
          <button
            type="button"
            :class="choiceClass"
            :aria-pressed="areFree(objects)"
            @click="choose(null, $event)"
          >
            <span class="grid h-8 place-items-center"><AppIcon name="close" /></span>
            <span class="text-small">{{ text('assign.nobody') }}</span>
          </button>
          <button v-if="hasMany" type="button" :class="choiceClass" @click="begun = ''">
            <span class="grid h-8 place-items-center"><AppIcon name="people" /></span>
            <span class="text-small">{{ text('assign.all') }}</span>
          </button>
        </div>
        <p role="status" class="px-1 text-small text-ink-soft empty:sr-only">
          {{ isFull ? text('assign.full', { count: limits.assigneesPerObject }) : '' }}
        </p>
        <p class="px-1 text-small text-ink-soft pointer-coarse:hidden">{{ text('assign.keep') }}</p>
      </div>
    </template>
  </UPopover>
</template>
