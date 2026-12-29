<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { BoardSummary, PlaceChoice, Project } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import { currentMe } from '~/session/session';
import NewTeam from './NewTeam.vue';
import PlaceLink from './PlaceLink.vue';
import ProjectLinks from './ProjectLinks.vue';
import TeamMark from './TeamMark.vue';
import { knownTeams } from './use-teams';

/** The way between the own boards and those of the teams, with the projects of the open one. */
const {
  look,
  team = null,
  projects = [],
  project = null,
} = defineProps<{
  look: 'column' | 'row';
  /** The open one, with its projects by name. */
  team?: Id | null;
  projects?: readonly Project[];
  project?: Id | null;
}>();
const emit = defineEmits<{ drop: [board: BoardSummary, place: PlaceChoice] }>();

const { locale } = useI18n();
const text = useText();
const route = useRoute();

const teams = computed(() => {
  const { compare } = new Intl.Collator(locale.value, { numeric: true });
  return knownTeams.value.toSorted((a, b) => compare(a.name, b.name));
});
const mayCreate = computed(() => currentMe.value?.role !== 'guest');
const openTeam = computed(() => teams.value.find(({ id }) => id === team));

function drop(board: BoardSummary, place: PlaceChoice): void {
  emit('drop', board, place);
}
</script>

<template>
  <nav :aria-label="text('overview.places')">
    <ul class="flex gap-1" :class="look === 'row' ? 'flex-wrap items-center' : 'flex-col'">
      <li>
        <PlaceLink to="/" :is-current="route.path === '/'">
          {{ text('overview.myOverview') }}
        </PlaceLink>
      </li>
      <li v-for="entry in teams" :key="entry.id" class="max-w-full">
        <PlaceLink
          :to="`/teams/${entry.id}`"
          :is-current="entry.id === team && project === null"
          :place="{ type: 'team', team: entry.id, project: null }"
          @drop="drop"
        >
          <TeamMark :team="entry" />
          <span class="truncate"
            ><bdi>{{ entry.name }}</bdi></span
          >
        </PlaceLink>
        <ProjectLinks
          v-if="look === 'column' && entry.id === team && projects.length > 0"
          class="ms-8 mt-1 flex flex-col gap-1"
          :aria-label="text('overview.projectsOf', { team: entry.name })"
          :team="entry.id"
          :projects="projects"
          :project="project"
          @drop="drop"
        />
      </li>
      <li v-if="mayCreate">
        <NewTeam />
      </li>
      <li v-if="mayCreate && look === 'column'" class="mt-2 border-t border-line pt-3">
        <PlaceLink to="/trash" :is-current="route.path === '/trash'">
          <AppIcon name="trash" />
          {{ text('overview.trash') }}
        </PlaceLink>
      </li>
    </ul>
    <ProjectLinks
      v-if="look === 'row' && openTeam && projects.length > 0"
      class="mt-1 flex flex-wrap items-center gap-1"
      :aria-label="text('overview.projectsOf', { team: openTeam.name })"
      :team="openTeam.id"
      :projects="projects"
      :project="project"
      @drop="drop"
    />
  </nav>
</template>
