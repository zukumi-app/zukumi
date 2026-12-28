<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { BoardSummary, PlaceChoice, Project } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import { currentMe } from '~/session/session';
import { dragLeave, dragOver, isTarget, takeDropped } from './dragged-board';
import TeamMark from './TeamMark.vue';
import { knownTeams } from './use-teams';

/** The way between the own boards and those of the teams, with the projects of the open one. */
const {
  team = null,
  projects = [],
  project = null,
} = defineProps<{
  /** The open one, with its projects by name. */
  team?: Id | null;
  projects?: readonly Project[];
  project?: Id | null;
}>();
const emit = defineEmits<{ drop: [board: BoardSummary, place: PlaceChoice] }>();
const withTexts = useAreaLoader();
const TeamForm = defineAsyncComponent(withTexts(['teams'], () => import('./TeamForm.vue')));

const { locale } = useI18n();
const text = useText();
const route = useRoute();

const teams = computed(() => {
  const { compare } = new Intl.Collator(locale.value, { numeric: true });
  return knownTeams.value.toSorted((a, b) => compare(a.name, b.name));
});
const mayCreate = computed(() => currentMe.value?.role !== 'guest');
const isCreating = shallowRef(false);

const placeOf = (id: Id, inProject: Id | null = null): PlaceChoice => ({
  type: 'team',
  team: id,
  project: inProject,
});

function drop(place: PlaceChoice): void {
  const board = takeDropped();
  if (board !== null) emit('drop', board, place);
}
</script>

<template>
  <nav :aria-label="text('overview.places')">
    <ul class="flex flex-col gap-1">
      <li>
        <RouterLink to="/" class="place" :aria-current="route.path === '/' ? 'page' : undefined">
          {{ text('overview.myOverview') }}
        </RouterLink>
      </li>
      <li v-for="entry in teams" :key="entry.id" class="max-w-full">
        <RouterLink
          :to="`/teams/${entry.id}`"
          class="place"
          :class="{ target: isTarget(placeOf(entry.id)) }"
          :aria-current="entry.id === team && project === null ? 'page' : undefined"
          @dragover="dragOver($event, placeOf(entry.id))"
          @dragleave="dragLeave"
          @drop.prevent="drop(placeOf(entry.id))"
        >
          <TeamMark :team="entry" />
          <span class="truncate">{{ entry.name }}</span>
        </RouterLink>
        <ul
          v-if="entry.id === team && projects.length > 0"
          class="ms-8 mt-1 flex flex-col gap-1"
          :aria-label="text('overview.projectsOf', { team: entry.name })"
        >
          <li v-for="{ id, name } in projects" :key="id">
            <RouterLink
              :to="{ path: `/teams/${entry.id}`, query: { project: id } }"
              class="place"
              :class="{ target: isTarget(placeOf(entry.id, id)) }"
              :aria-current="id === project ? 'page' : undefined"
              @dragover="dragOver($event, placeOf(entry.id, id))"
              @dragleave="dragLeave"
              @drop.prevent="drop(placeOf(entry.id, id))"
            >
              <span class="truncate">{{ name }}</span>
            </RouterLink>
          </li>
        </ul>
      </li>
      <li v-if="mayCreate">
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('overview.newTeam')"
          @click="isCreating = true"
        >
          <template #leading><AppIcon name="add" /></template>
        </UButton>
      </li>
      <li v-if="mayCreate" class="mt-2 border-t border-line pt-3">
        <RouterLink
          to="/trash"
          class="place"
          :aria-current="route.path === '/trash' ? 'page' : undefined"
        >
          <AppIcon name="trash" />
          {{ text('overview.trash') }}
        </RouterLink>
      </li>
    </ul>
    <TeamForm
      v-if="isCreating"
      @saved="(saved) => navigateTo(`/teams/${saved.id}`)"
      @close="isCreating = false"
    />
  </nav>
</template>

<style scoped>
.place {
  display: flex;
  align-items: center;
  border-radius: var(--zk-rounded-sm);
  gap: var(--zk-spacing-2);
  min-block-size: 40px;
  padding-inline: 12px;
}

.place:hover {
  background: var(--zk-color-hover);
}

.place[aria-current='page'] {
  background: var(--zk-color-active);
  color: var(--zk-color-on-active);
}

.place.target {
  outline: 2px solid var(--zk-color-focus);
}

@media (pointer: coarse) {
  .place {
    min-block-size: 44px;
  }
}
</style>
