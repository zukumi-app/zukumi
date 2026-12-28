<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { BoardSummary, PlaceChoice, Project } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import PageHeader from '~/look/PageHeader.vue';
import { showNotice } from '~/notice/notices';
import TeamMark from './TeamMark.vue';
import TeamNav from './TeamNav.vue';
import { areTeamsLoaded, knownTeams, refreshTeams } from './use-teams';

/** Page of a place with the way to all others beside it, or behind a button in a narrow window. */
const {
  name,
  team = null,
  projects = [],
  project = null,
} = defineProps<{
  /** What the button calls this place where there is no room for the list. */
  name: string;
  team?: Id | null;
  projects?: readonly Project[];
  project?: Id | null;
}>();
const emit = defineEmits<{ drop: [board: BoardSummary, place: PlaceChoice] }>();
defineSlots<{ default: () => unknown }>();

const DialogFrame = defineAsyncComponent(() => import('~/look/DialogFrame.vue'));

const text = useText();
const problemText = useProblemText();
const route = useRoute();
const openTeam = computed(() => knownTeams.value.find(({ id }) => id === team));
/** Until then the list only keeps its room. Everything else is there at once. */
const isSettled = shallowRef(areTeamsLoaded.value);
const isShowingPlaces = shallowRef(false);
const content = useTemplateRef<HTMLElement>('content');

async function load(): Promise<void> {
  try {
    await refreshTeams();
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
    <PageHeader />
    <main class="mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <button
        type="button"
        class="skip rounded-sm bg-active px-3 text-label text-on-active"
        @click="content?.focus()"
      >
        {{ text('overview.toBoards') }}
      </button>
      <div class="beside mx-auto">
        <TeamNav
          class="side"
          :class="{ invisible: !isSettled }"
          :team="team"
          :projects="projects"
          :project="project"
          @drop="(board, place) => emit('drop', board, place)"
        />
        <UButton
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
          <TeamNav :team="team" :projects="projects" :project="project" />
        </DialogFrame>
        <div ref="content" tabindex="-1" class="flex min-w-0 flex-col gap-10 outline-none">
          <slot />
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

.side {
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

  .side {
    position: sticky;
    display: block;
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
