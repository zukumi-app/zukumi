<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { Id } from '@zukumi/model';
import type { PeopleOnBoard, PersonRef } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import PanelHead from '~/look/PanelHead.vue';
import { useGuestRemoval } from '~/sharing/use-guest-removal';
import { DragOut } from '~/toolbar/drag-out';
import { peopleToChoose } from './changing-assignee';
import PersonFigure from './PersonFigure.vue';
import PersonRow from './PersonRow.vue';
import { mostAtOnce } from './present';
import { usePeopleSearch } from './use-people-search';
import type { AssignableObject } from './use-figures';
import { usePersonName } from './use-person-name';

/** Everybody who is here, and what can be done with them on the board. */
const {
  board,
  people,
  own,
  mayEdit,
  mayShare,
  mayFollow,
  mayLead,
  mayRemove,
  frames,
  target,
  counts,
  loadPeople,
} = defineProps<{
  board: Id;
  /** The own person first. */
  people: readonly PersonRef[];
  own: Id;
  mayEdit: boolean;
  mayShare: boolean;
  /** Not while nobody may learn who works where. */
  mayFollow: boolean;
  /** Whether the person may set an order of turns. */
  mayLead: boolean;
  /** Whether the person may end the access of guests. */
  mayRemove: boolean;
  frames: readonly { readonly id: Id; readonly name: string }[];
  /** The single selected note or card, somebody can take care of it. */
  target: AssignableObject | null;
  /** How much each person takes care of, null while nobody can be put in charge. */
  counts: ReadonlyMap<Id, number> | null;
  loadPeople: () => Promise<PeopleOnBoard>;
}>();
const emit = defineEmits<{
  follow: [person: PersonRef];
  drag: [person: Id, event: PointerEvent];
  place: [person: Id, frame: Id | null];
  assign: [person: Id, object: Id];
  release: [person: Id, object: Id];
  hold: [person: Id];
  plan: [];
  turns: [];
  invite: [];
  close: [];
}>();
const text = useText();
const personName = usePersonName();

const { removed, isBusy, remove } = useGuestRemoval(board);
const outcome = useTemplateRef<HTMLElement>('outcome');
async function removeGuest(guest: PersonRef): Promise<void> {
  // The button goes with the guest, so the focus moves to what it has done.
  if (await remove(guest)) outcome.value?.focus();
}

const hasFigures = computed(() => mayEdit);
const isAlone = computed(() => people.length < 2);

/** Those who are not here can take care of something as well. */
const onBoard = shallowRef<PeopleOnBoard>({ people: [], assignable: [] });
const mayAssign = computed(() => hasFigures.value && counts !== null);
watch(
  mayAssign,
  (isAllowed) => {
    if (!isAllowed) {
      onBoard.value = { people: [], assignable: [] };
      return;
    }
    loadPeople()
      .then((loaded) => {
        onBoard.value = loaded;
      })
      // Whoever is here stands in the list anyway.
      .catch(() => undefined);
  },
  { immediate: true },
);
const everybody = computed(() => peopleToChoose([], people, onBoard.value));
const { query, found, count, isAsked } = usePeopleSearch(
  () => everybody.value,
  () => own,
);
const hasMany = computed(
  () => everybody.value.here.length + everybody.value.away.length > mostAtOnce,
);
const groups = computed(() =>
  (['here', 'away'] as const)
    .map((name) => ({ name, people: hasMany.value ? found.value[name] : everybody.value[name] }))
    .filter((group) => group.people.length > 0),
);

const dragOut = new DragOut<Id>((person, event) => {
  emit('drag', person, event);
});

function actionsFor({ id }: PersonRef): DropdownMenuItem[][] {
  const isAssigned = target?.assignees.includes(id) === true;
  return [
    [
      {
        label: text('figures.place'),
        onSelect: () => {
          emit('place', id, null);
        },
      },
      ...frames.map(({ id: frame, name }) => ({
        label: text('figures.placeIn', { frame: name }),
        onSelect: () => {
          emit('place', id, frame);
        },
      })),
    ],
    mayAssign.value
      ? [
          {
            label: text('figures.hold'),
            onSelect: () => {
              emit('hold', id);
            },
          },
        ]
      : [],
    target === null || (!mayAssign.value && !isAssigned)
      ? []
      : [
          {
            label: text(isAssigned ? 'figures.release' : 'figures.assign', { object: target.name }),
            onSelect: () => {
              if (isAssigned) emit('release', id, target.id);
              else emit('assign', id, target.id);
            },
          },
        ],
  ].filter((group) => group.length > 0);
}
</script>

<template>
  <aside
    :aria-label="text('figures.title')"
    class="floating flex max-h-full flex-col gap-4 overflow-y-auto px-4 pt-3 pb-4"
    data-area="panel"
    @keydown.esc.stop="emit('close')"
  >
    <PanelHead :title="text('figures.title')" @close="emit('close')" />
    <div v-if="isAlone" class="flex flex-col items-start gap-3">
      <p>{{ text('figures.alone') }}</p>
      <UButton v-if="mayShare" :label="text('figures.invite')" @click="emit('invite')" />
    </div>
    <template v-if="hasMany">
      <UInput
        v-model="query"
        type="search"
        class="w-full"
        :aria-label="text('assign.search')"
        :placeholder="text('assign.search')"
      />
      <p role="status" class="text-small text-ink-soft" :class="{ 'sr-only': !isAsked }">
        {{
          isAsked ? (count === 0 ? text('assign.noMatch') : text('assign.found', { count })) : ''
        }}
      </p>
    </template>
    <div class="flex flex-col gap-3" :class="{ 'max-h-96 overflow-y-auto': hasMany }">
      <section v-for="group in groups" :key="group.name">
        <h3 v-if="group.name === 'away'" class="pb-1 text-small text-ink-soft">
          {{ text('assign.away') }}
        </h3>
        <ul
          :aria-label="text(group.name === 'here' ? 'people.here' : 'assign.away')"
          class="flex flex-col gap-1"
        >
          <li
            v-for="person in group.people"
            :key="person.id"
            class="flex min-h-11 items-center gap-2"
          >
            <PersonRow
              :person="person"
              :name="
                person.id === own
                  ? text('figures.you', { name: personName(person) })
                  : personName(person)
              "
              :count="counts?.get(person.id) ?? 0"
            >
              <!-- Only the figure, so that a finger can still scroll the list. -->
              <span
                class="shrink-0"
                :class="{ 'cursor-grab touch-none select-none': hasFigures }"
                v-bind="hasFigures ? dragOut.listenersFor(person.id) : {}"
              >
                <PersonFigure
                  :id="person.id"
                  :name="person.name"
                  :color="person.color"
                  :picture="person.picture"
                  :is-away="group.name !== 'here'"
                  class="h-9"
                />
              </span>
            </PersonRow>
            <UButton
              v-if="mayFollow && group.name === 'here' && person.id !== own"
              color="neutral"
              variant="ghost"
              :label="text('figures.follow')"
              :aria-label="text('people.follow', { name: personName(person) })"
              @click="emit('follow', person)"
            />
            <UDropdownMenu v-if="hasFigures" :items="actionsFor(person)">
              <BarButton :label="text('figures.more', { name: personName(person) })">
                <AppIcon name="more" />
              </BarButton>
            </UDropdownMenu>
            <BarButton
              v-if="
                mayRemove && group.name === 'here' && person.label === 'guest' && person.id !== own
              "
              :label="text('share.remove', { name: personName(person) })"
              :aria-disabled="isBusy"
              @click="removeGuest(person)"
            >
              <AppIcon name="close" />
            </BarButton>
          </li>
        </ul>
      </section>
    </div>
    <div ref="outcome" role="status" tabindex="-1" class="outline-none empty:sr-only">
      <template v-if="removed">
        <p>{{ text('share.removed', { name: personName(removed) }) }}</p>
        <p>{{ text('links.canReturn') }}</p>
        <!-- Which of the links it was stands in the dialog. -->
        <UButton
          v-if="mayShare"
          color="neutral"
          variant="outline"
          class="mt-2"
          :label="text('links.replaceNow')"
          @click="emit('invite')"
        />
      </template>
    </div>
    <p v-if="hasFigures" class="text-small text-ink-soft">
      {{ text(mayAssign ? 'figures.hint' : 'figures.hintPlain') }}
    </p>
    <div v-if="hasFigures || mayLead" class="flex flex-wrap gap-2">
      <UButton
        v-if="hasFigures"
        color="neutral"
        variant="outline"
        :label="text('figures.plan.open')"
        @click="emit('plan')"
      />
      <UButton
        v-if="mayLead"
        color="neutral"
        variant="outline"
        :label="text('workshop.turns')"
        @click="emit('turns')"
      />
    </div>
  </aside>
</template>
