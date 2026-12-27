<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { showNotice } from '~/notice/notices';
import { currentMe } from '~/session/session';
import TeamMark from './TeamMark.vue';
import { knownTeams, refreshTeams } from './use-teams';

/** The way between the own boards and those of the teams. */
const withTexts = useAreaLoader();
const TeamForm = defineAsyncComponent(withTexts(['teams'], () => import('./TeamForm.vue')));

const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();

const teams = computed(() => {
  const { compare } = new Intl.Collator(locale.value, { numeric: true });
  return knownTeams.value.toSorted((a, b) => compare(a.name, b.name));
});
const mayCreate = computed(() => currentMe.value?.role !== 'guest');
const isCreating = shallowRef(false);

async function load(): Promise<void> {
  try {
    await refreshTeams();
  } catch (error) {
    showNotice({ text: problemText(error) });
  }
}

void load();
</script>

<template>
  <nav v-if="teams.length > 0 || mayCreate" :aria-label="text('overview.places')">
    <ul class="-mx-3 flex flex-wrap items-center gap-1">
      <li>
        <RouterLink to="/" class="place">{{ text('overview.myOverview') }}</RouterLink>
      </li>
      <li v-for="team in teams" :key="team.id" class="max-w-full">
        <RouterLink :to="`/teams/${team.id}`" class="place">
          <TeamMark :team="team" />
          <span class="truncate">{{ team.name }}</span>
        </RouterLink>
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
    </ul>
    <TeamForm
      v-if="isCreating"
      @saved="(team) => navigateTo(`/teams/${team.id}`)"
      @close="isCreating = false"
    />
  </nav>
</template>

<style scoped>
.place {
  display: flex;
  align-items: center;
  border-radius: var(--sr-rounded-sm);
  gap: var(--sr-spacing-2);
  min-block-size: 40px;
  padding-inline: 12px;
}

.place:hover {
  background: var(--sr-color-hover);
}

.place[aria-current='page'] {
  background: var(--sr-color-active);
  color: var(--sr-color-on-active);
}

@media (pointer: coarse) {
  .place {
    min-block-size: 44px;
  }
}
</style>
