<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { BoardSummary, PlaceChoice, Project } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import PageHeader from '~/look/PageHeader.vue';
import { showNotice } from '~/notice/notices';
import { currentMe } from '~/session/session';
import {
  countTeams,
  hasManyTeams,
  keepRowHeight,
  recallAnyTeam,
  recallManyTeams,
  recallRowHeight,
} from './many-teams';
import NewTeam from './NewTeam.vue';
import PlaceLink from './PlaceLink.vue';
import TeamMark from './TeamMark.vue';
import TeamNav from './TeamNav.vue';
import { areTeamsLoaded, knownTeams, refreshTeams } from './use-teams';

/**
 * Page of a place with the way to all others. A few stand in a row above it. Many stand beside it, or
 * behind a button in a narrow window.
 */
const {
  name,
  team = null,
  projects = [],
  project = null,
  isLoading,
  hasSearch,
} = defineProps<{
  /** What the button calls this place where there is no room for the list. */
  name: string;
  team?: Id | null;
  projects?: readonly Project[];
  project?: Id | null;
  /** What stands below the page waits for it, because it would move down. */
  isLoading?: boolean;
  /** Has a field that finds boards. */
  hasSearch?: boolean;
}>();
const emit = defineEmits<{ drop: [board: BoardSummary, place: PlaceChoice] }>();
defineSlots<{ default: () => unknown }>();

const DialogFrame = defineAsyncComponent(() => import('~/look/DialogFrame.vue'));

const text = useText();
const problemText = useProblemText();
const route = useRoute();
const openTeam = computed(() => knownTeams.value.find(({ id }) => id === team));
recallManyTeams(localStorage);
/** Until then the teams only keep their room. */
const isSettled = shallowRef(areTeamsLoaded.value);
const isMany = computed(() => hasManyTeams.value === true);
const look = computed(() => {
  const wanted = currentMe.value?.preferences.overviewTeams;
  if (wanted === 'always') return 'column';
  return wanted !== 'never' && isMany.value ? 'column' : 'row';
});
/** In a narrow window, a long list would push the boards out of sight. */
const isFolded = computed(() => look.value === 'column' || isMany.value);
const hasTrash = computed(
  () => look.value === 'row' && currentMe.value?.role !== 'guest' && route.path !== '/trash',
);
/** Does not follow a team created here, whose form would go before it has saved everything. */
const hasTeams = shallowRef(
  areTeamsLoaded.value ? knownTeams.value.length > 0 : recallAnyTeam(localStorage),
);
/** Without a team, the overview is the only place, so a row would lead nowhere else. */
const isOnlyPlace = computed(() => look.value === 'row' && !hasTeams.value && route.path === '/');
const isShowingPlaces = shallowRef(false);
const content = useTemplateRef<HTMLElement>('content');
const nav = useTemplateRef<{ $el: HTMLElement }>('nav');
const keptRoom = computed(() =>
  look.value === 'row' && !isSettled.value
    ? { minBlockSize: `${String(recallRowHeight(localStorage))}px` }
    : {},
);

/** Without the projects of a team, which only some pages show. */
function measureRow(): void {
  if (look.value !== 'row' || nav.value === null) return;
  const row = nav.value.$el.querySelector('ul');
  if (row !== null) keepRowHeight(row.offsetHeight, localStorage);
}

/** The teams can arrive while the page is still put together out of sight, where nothing has a height. */
const isShown = shallowRef(false);
onMounted(() => {
  isShown.value = true;
});
watch(
  () => isShown.value && isSettled.value && areTeamsLoaded.value,
  (canMeasure) => {
    if (canMeasure) measureRow();
  },
  { flush: 'post' },
);

async function load(): Promise<void> {
  try {
    await refreshTeams();
    if (!areTeamsLoaded.value) return;
    countTeams(knownTeams.value.length, localStorage);
    hasTeams.value = knownTeams.value.length > 0;
  } catch (error) {
    showNotice({ text: problemText(error) });
  } finally {
    isSettled.value = true;
  }
}

watch(
  () => route.fullPath,
  () => {
    isShowingPlaces.value = false;
  },
);
void load();
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PageHeader :has-search="hasSearch" />
    <main class="mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <button
        v-if="isFolded"
        type="button"
        class="skip rounded-sm bg-active px-3 text-label text-on-active"
        @click="content?.focus()"
      >
        {{ text('overview.toBoards') }}
      </button>
      <div class="mx-auto" :class="look === 'column' ? 'beside' : 'below'">
        <TeamNav
          v-if="!isOnlyPlace"
          ref="nav"
          :style="keptRoom"
          :look="look"
          :class="{ side: look === 'column', wide: isFolded, invisible: !isSettled }"
          :team="team"
          :projects="projects"
          :project="project"
          @drop="(board, place) => emit('drop', board, place)"
        />
        <UButton
          v-if="isFolded"
          color="neutral"
          variant="outline"
          class="places mb-6 max-w-full"
          aria-haspopup="dialog"
          @click="isShowingPlaces = true"
        >
          <TeamMark v-if="openTeam" :team="openTeam" />
          <span class="truncate">{{ name }}</span>
          <AppIcon name="chevron" />
        </UButton>
        <DialogFrame
          v-if="isShowingPlaces"
          :title="text('overview.places')"
          @close="isShowingPlaces = false"
        >
          <TeamNav look="column" :team="team" :projects="projects" :project="project" />
        </DialogFrame>
        <!-- A row may need several lines, so the page waits a moment for the teams. -->
        <div
          ref="content"
          tabindex="-1"
          class="flex min-w-0 flex-col gap-10 outline-none"
          :class="{ late: look === 'row' && !isSettled }"
        >
          <slot />
          <div
            v-if="hasTrash"
            class="-ms-3 flex flex-wrap items-center gap-1"
            :class="{ invisible: isLoading }"
          >
            <NewTeam v-if="isOnlyPlace" />
            <PlaceLink to="/trash" :is-current="false">
              <AppIcon name="trash" />
              {{ text('overview.trash') }}
            </PlaceLink>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.skip {
  display: none;
  min-block-size: 40px;
}

/* Only for the keyboard, in front of the long list of teams. */
.skip:not(:focus) {
  position: absolute;
  overflow: hidden;
  block-size: 1px;
  clip-path: inset(50%);
  inline-size: 1px;
  min-block-size: 0;
  padding: 0;
}

.skip:focus {
  margin-block-end: var(--zk-spacing-4);
}

.below {
  max-inline-size: 1280px;
}

.below > nav {
  margin-block-end: var(--zk-spacing-6);
  /* The names of the places stand in line with the page. */
  margin-inline: -12px;
}

.wide {
  display: none;
}

@media (width >= 820px) {
  .beside {
    display: grid;
    gap: var(--zk-spacing-6);
    grid-template-columns: 264px minmax(0, 1fr);
    max-inline-size: 1584px;
  }

  .skip {
    display: block;
  }

  .places {
    display: none;
  }

  .wide {
    display: block;
  }

  .side {
    position: sticky;
    overflow: auto;
    align-self: start;
    inset-block-start: 12px;
    /* Room for the ring of the focus. */
    margin: -4px;
    max-block-size: calc(100dvh - 24px);
    padding: 4px;
  }
}
</style>
