<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { BoardSummary, PlaceChoice, Project } from '@zukumi/model/service';
import PlaceLink from './PlaceLink.vue';

/** The way to the projects of the open team. */
const { team, projects, project } = defineProps<{
  team: Id;
  projects: readonly Project[];
  /** The open one. */
  project: Id | null;
}>();
const emit = defineEmits<{ drop: [board: BoardSummary, place: PlaceChoice] }>();
</script>

<template>
  <ul>
    <li v-for="{ id, name } in projects" :key="id" class="max-w-full">
      <PlaceLink
        :to="{ path: `/teams/${team}`, query: { project: id } }"
        :is-current="id === project"
        :place="{ type: 'team', team, project: id }"
        @drop="(board, place) => emit('drop', board, place)"
      >
        <span class="truncate"
          ><bdi>{{ name }}</bdi></span
        >
      </PlaceLink>
    </li>
  </ul>
</template>
