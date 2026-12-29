<script setup lang="ts">
import type { Id, Right } from '@zukumi/model';
import type { BoardDetails, PersonRef } from '@zukumi/model/service';
import type { SessionState } from '~/connection/session-contract';
import { isLinkGuest } from '~/joining/link-guest';
import AppIcon from '~/look/AppIcon.vue';
import AppSign from '~/look/AppSign.vue';
import { vTip } from '~/look/tip';
import PeopleStack from '~/people/PeopleStack.vue';
import PersonMenu from '~/people/PersonMenu.vue';
import { useFigureRoom } from '~/people/figure-room';
import { presentPersons } from '~/people/present';
import { needsAttention } from '~/saving/needs-attention';
import SaveStatusLine from '~/saving/SaveStatusLine.vue';
import { currentMe } from '~/session/session';
import TeamMark from '~/teams/TeamMark.vue';
import { usePlaceText } from '~/teams/use-place-text';
import BoardTitle from './BoardTitle.vue';
import type { MoreAction } from './more-action';
import MoreMenu from './MoreMenu.vue';
import { useOtherPointers } from './use-other-pointers';

const {
  board,
  right,
  session,
  unread,
  mayChange,
  mayShare,
  isSettled,
  isSaving,
  isOutlineOpen,
  isSearchOpen,
  arePeopleOpen,
  mayFollow,
} = defineProps<{
  board: BoardDetails;
  /** What the person may do right now. */
  right: Right;
  session: SessionState | null;
  /** Comment threads with something new, `null` where there are no comments. */
  unread: number | null;
  mayChange: boolean;
  mayShare: boolean;
  /** Whether it is known what stands to the right of the people, who would move otherwise. */
  isSettled: boolean;
  /** Whether a change to the board itself, such as its name, is on its way. */
  isSaving: boolean;
  isOutlineOpen: boolean;
  isSearchOpen: boolean;
  arePeopleOpen: boolean;
  /** Not while nobody may learn who works where. */
  mayFollow: boolean;
}>();
const emit = defineEmits<{
  rename: [name: string];
  act: [action: MoreAction];
  unsaved: [];
  follow: [person: PersonRef];
  dragPerson: [person: Id, event: PointerEvent];
}>();
defineSlots<{
  workshop?: (scope: { present: typeof persons.value }) => unknown;
  comments?: () => unknown;
}>();

const text = useText();
const placeText = usePlaceText();
const { keysOf } = useKeyNames();
const { areShown: arePointersShown, toggle: togglePointers } = useOtherPointers();
const own = computed(() => currentMe.value?.person.id ?? '');
const place = computed(() => placeText.place(board.place));
const persons = computed(() => presentPersons(session?.people ?? [], own.value));
/** The own person first. */
const everybody = computed(() => {
  const me = currentMe.value?.person;
  return me === undefined ? persons.value : [me, ...persons.value];
});
const row = useTemplateRef<HTMLElement>('row');
const figureRoom = useFigureRoom(
  row,
  (part) => !part.matches('[data-part=name], [data-part=people]'),
);
const title = useTemplateRef<{ isUnsaved: boolean }>('title');
/** The session only knows the contents. */
const saving = computed(() =>
  session?.status === 'saved' && (isSaving || title.value?.isUnsaved === true)
    ? { ...session, status: 'saving' as const }
    : session,
);
const hasTrouble = computed(
  () =>
    session !== null &&
    (session.status === 'offline' ||
      session.status === 'reconnecting' ||
      session.unreadable > 0 ||
      needsAttention(session)),
);
</script>

<template>
  <header class="shrink-0 bg-ground px-3 md:px-4" data-area="header">
    <div ref="row" class="flex h-(--zk-component-header-height) items-center gap-3 max-sm:gap-1">
      <AppSign v-if="isLinkGuest" />
      <RouterLink
        v-else
        to="/"
        :aria-label="text('common.toOverview')"
        class="grid place-items-center rounded-sm pointer-coarse:size-11"
      >
        <AppSign />
      </RouterLink>
      <div class="flex min-w-0 flex-1 items-center gap-4" data-part="name">
        <div class="min-w-0">
          <BoardTitle
            ref="title"
            :name="board.name"
            :is-read-only="!mayChange"
            @rename="emit('rename', $event)"
          />
          <p
            class="flex items-center gap-1.5 px-1.5 text-small text-ink-soft"
            :class="{ 'max-md:hidden': hasTrouble }"
          >
            <TeamMark v-if="board.place.type === 'team'" :team="board.place.team" class="size-5!" />
            <span class="truncate">{{ place }}</span>
          </p>
        </div>
        <SaveStatusLine
          v-if="saving"
          :state="saving"
          class="max-md:hidden"
          @open="emit('unsaved')"
        />
      </div>
      <PeopleStack
        v-if="isSettled && everybody.length > 0"
        :persons="everybody"
        :own="own"
        :is-open="arePeopleOpen"
        :room="figureRoom"
        data-part="people"
        class="shrink-0 max-sm:hidden"
        @open="emit('act', 'people')"
        @drag="(person, event) => emit('dragPerson', person, event)"
      />
      <slot name="workshop" :present="persons" />
      <!-- Symbols that belong together stand close. Only between groups there is more room. -->
      <div class="flex shrink-0 items-center max-sm:hidden" data-part="symbols">
        <slot name="comments" />
        <button
          v-tip="{
            text: text(arePointersShown ? 'board.pointers.hide' : 'board.pointers.show'),
            keys: keysOf('pointers'),
          }"
          type="button"
          class="grid size-10 shrink-0 place-items-center rounded-sm hover:bg-hover aria-pressed:bg-active aria-pressed:text-on-active max-lg:hidden pointer-coarse:size-11"
          :aria-label="text('board.pointers.hide')"
          :aria-pressed="!arePointersShown"
          @click="togglePointers"
        >
          <AppIcon :name="arePointersShown ? 'pointers' : 'pointersOff'" />
        </button>
        <button
          v-tip="{ text: text('boardSearch.title'), keys: keysOf('search') }"
          type="button"
          class="grid size-10 shrink-0 place-items-center rounded-sm hover:bg-hover aria-expanded:bg-active aria-expanded:text-on-active max-md:hidden pointer-coarse:size-11"
          :aria-expanded="isSearchOpen"
          @click="emit('act', 'search')"
        >
          <AppIcon name="search" />
          <span class="sr-only">{{ text('boardSearch.title') }}</span>
        </button>
        <button
          v-tip="{ text: text('outline.title'), keys: keysOf('outline') }"
          type="button"
          class="grid size-10 shrink-0 place-items-center rounded-sm hover:bg-hover aria-expanded:bg-active aria-expanded:text-on-active max-md:hidden pointer-coarse:size-11"
          :aria-label="text('outline.title')"
          :aria-expanded="isOutlineOpen"
          @click="emit('act', 'outline')"
        >
          <AppIcon name="list" />
        </button>
      </div>
      <UButton
        v-if="mayShare"
        class="max-sm:hidden"
        color="neutral"
        variant="outline"
        :aria-label="text('overview.shareBoard', { board: board.name })"
        @click="emit('act', 'share')"
      >
        <AppIcon name="share" />
        <span class="max-lg:hidden">{{ text('share.button') }}</span>
      </UButton>
      <MoreMenu
        :board="board"
        :right="right"
        :people="persons"
        :unread="unread"
        :may-share="mayShare"
        :may-follow="mayFollow"
        @act="emit('act', $event)"
        @follow="emit('follow', $event)"
      />
      <PersonMenu />
    </div>
    <!-- On a narrow page trouble with saving takes the whole width, so that nothing is cut off. -->
    <SaveStatusLine
      v-if="session && hasTrouble"
      :state="session"
      class="min-h-8 px-1.5 pb-1 md:hidden"
      @open="emit('unsaved')"
    />
  </header>
</template>
