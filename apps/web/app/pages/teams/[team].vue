<script setup lang="ts">
import type { BoardSummary, Id, Project, Team } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import MascotLook from '~/look/MascotLook.vue';
import PageHeader from '~/look/PageHeader.vue';
import { showNotice } from '~/notice/notices';
import BoardCard from '~/overview/BoardCard.vue';
import BoardCommands from '~/overview/BoardCommands.vue';
import { useNewBoard } from '~/overview/use-new-board';
import { useBoards } from '~/overview/useBoards';
import { currentMe } from '~/session/session';
import { deleteTeam, loadProjects, loadTeam } from '~/teams/routes';
import TeamMark from '~/teams/TeamMark.vue';
import TeamNav from '~/teams/TeamNav.vue';
import { useStanding } from '~/teams/use-standing';
import { byProjectName, dropTeam } from '~/teams/use-teams';
import { useTeamProblem } from '~/teams/use-team-problem';

definePageMeta({ areas: ['teams'], key: (route) => String(route.params.team) });

const withTexts = useAreaLoader();
const TeamForm = defineAsyncComponent(() => import('~/teams/TeamForm.vue'));
const DialogFrame = defineAsyncComponent(() => import('~/look/DialogFrame.vue'));
const LeavingQuestion = defineAsyncComponent(() => import('~/teams/LeavingQuestion.vue'));
const TeamMembers = defineAsyncComponent(
  withTexts(['account'], () => import('~/teams/TeamMembers.vue')),
);
const ProjectForm = defineAsyncComponent(
  withTexts(['sharing'], () => import('~/teams/ProjectForm.vue')),
);

const { locale } = useI18n();
const text = useText();
const problemText = useTeamProblem();
const route = useRoute();
const router = useRouter();

const id = String(route.params.team);
const team = shallowRef<Team | null>(null);
const projects = shallowRef<readonly Project[]>([]);
const problem = shallowRef<unknown>(null);
const dialog = shallowRef<'team' | 'members' | 'leaving' | 'new_project' | 'project' | null>(null);
const isAsking = shallowRef(false);
const heading = useTemplateRef<HTMLElement>('heading');
const cancel = useTemplateRef<{ $el: HTMLElement }>('cancel');

const boards = useBoards(id);
const { list } = boards;
const { isCreating, create } = useNewBoard();

const sorted = computed(() => projects.value.toSorted(byProjectName(locale.value)));
/** The address names the project, so that a link leads to it. */
const project = computed(
  () => projects.value.find((candidate) => candidate.id === route.query.project) ?? null,
);
const shown = computed(() => {
  if (list.value.state !== 'ready') return [];
  return list.value.boards.filter(
    ({ place }) =>
      place.type === 'team' &&
      place.team.id === id &&
      (project.value === null || place.project?.id === project.value.id),
  );
});
const standingOf = useStanding();
const standing = computed(() => (team.value === null ? null : standingOf(team.value)));
const canWork = computed(() => standing.value?.mayWork === true);
const canManage = computed(() => standing.value?.mayManage === true);

async function load(): Promise<void> {
  problem.value = null;
  void boards.load();
  try {
    const loaded = await loadTeam(id);
    // Guests of the organisation see the boards they are invited to, but not how the team is organised.
    if (standingOf(loaded).seesInside) projects.value = await loadProjects(id);
    team.value = loaded;
  } catch (error) {
    problem.value = error;
  }
}

function showProject(chosen: Id | null): Promise<unknown> {
  return router.replace({ query: chosen === null ? {} : { project: chosen } });
}

function keepProject(saved: Project): void {
  projects.value = [...projects.value.filter((known) => known.id !== saved.id), saved];
  void showProject(saved.id);
}

async function forgetProject(): Promise<void> {
  projects.value = projects.value.filter((known) => known.id !== project.value?.id);
  await showProject(null);
  // Its boards stay in the team.
  await boards.refresh();
}

function changed(saved: Team): void {
  team.value = saved;
  void boards.refresh();
}

async function leave(): Promise<void> {
  dropTeam(id);
  await navigateTo('/');
}

async function ask(): Promise<void> {
  isAsking.value = true;
  await nextTick();
  cancel.value?.$el.focus();
}

async function erase(): Promise<void> {
  try {
    await deleteTeam(id);
    await leave();
  } catch (error) {
    isAsking.value = false;
    showNotice({ text: problemText(error) });
  }
}

const dragged = shallowRef<BoardSummary | null>(null);
/** Where the dragged board would land, `null` for the team without a project. */
const target = shallowRef<Id | null | undefined>();

function drag(event: DragEvent, board: BoardSummary): void {
  if (board.right !== 'full' || event.dataTransfer === null) return;
  event.dataTransfer.effectAllowed = 'move';
  dragged.value = board;
}

function hover(event: DragEvent, over: Id | null): void {
  if (dragged.value === null) return;
  event.preventDefault();
  target.value = over;
}

function endDrag(): void {
  dragged.value = null;
  target.value = undefined;
}

useHead({ title: () => team.value?.name ?? text('app.name') });
void load();
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PageHeader />
    <main class="mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <div class="mx-auto flex max-w-[1280px] flex-col gap-10">
        <TeamNav />

        <div v-if="problem" role="alert" class="flex flex-col items-start gap-3">
          <h1 class="text-title">{{ problemText(problem) }}</h1>
          <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
        </div>
        <p v-else-if="team === null" role="status" class="late">{{ text('teams.loading') }}</p>

        <template v-else>
          <div class="flex flex-wrap items-center gap-3">
            <TeamMark :team="team" class="size-9!" />
            <h1 ref="heading" tabindex="-1" class="min-w-0 text-display break-words">
              {{ team.name }}
            </h1>
            <div class="flex flex-wrap gap-2 md:ms-auto">
              <UButton
                v-if="standing?.seesInside"
                color="neutral"
                variant="outline"
                :label="text('teams.members.open')"
                @click="dialog = 'members'"
              />
              <UButton
                v-else
                color="neutral"
                variant="outline"
                :label="text('teams.members.leave')"
                @click="dialog = 'leaving'"
              />
              <UButton
                v-if="canManage"
                color="neutral"
                variant="outline"
                :label="text('teams.form.change')"
                @click="dialog = 'team'"
              />
              <UButton
                v-if="canWork"
                :label="text('overview.newBoard')"
                :disabled="isCreating"
                @click="create({ type: 'team', team: id, project: project?.id ?? null })"
              >
                <template #leading><AppIcon name="add" /></template>
              </UButton>
            </div>
          </div>

          <BoardCommands v-slot="{ actions, drop }" :state="boards" @gone="heading?.focus()">
            <nav v-if="standing?.seesInside" :aria-label="text('teams.project.list')">
              <ul class="-mx-3 flex flex-wrap items-center gap-1">
                <li v-for="entry in [null, ...sorted]" :key="entry?.id ?? ''" class="max-w-full">
                  <RouterLink
                    :to="{ query: entry === null ? {} : { project: entry.id } }"
                    class="tab"
                    :class="{ target: target === (entry?.id ?? null) }"
                    :aria-current="entry?.id === project?.id ? 'page' : undefined"
                    @dragover="hover($event, entry?.id ?? null)"
                    @dragleave="target = undefined"
                    @drop.prevent="
                      dragged &&
                      drop(dragged, { type: 'team', team: id, project: entry?.id ?? null })
                    "
                  >
                    <span class="truncate">
                      {{ entry === null ? text('overview.all') : entry.name }}
                    </span>
                  </RouterLink>
                </li>
                <li v-if="canWork && project">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    :label="text('teams.project.change')"
                    @click="dialog = 'project'"
                  />
                </li>
                <li v-if="canWork">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    :label="text('teams.project.create')"
                    @click="dialog = 'new_project'"
                  >
                    <template #leading><AppIcon name="add" /></template>
                  </UButton>
                </li>
              </ul>
            </nav>

            <MascotLook v-if="list.state === 'ready' && shown.length === 0" />
            <p v-if="list.state === 'loading'" role="status" class="late">
              {{ text('overview.loading') }}
            </p>
            <div
              v-else-if="list.state === 'failed'"
              role="alert"
              class="flex flex-col items-start gap-3"
            >
              <h2 class="text-label">{{ text('overview.errorTitle') }}</h2>
              <UButton
                color="neutral"
                variant="outline"
                :label="text('common.retry')"
                @click="boards.load"
              />
            </div>
            <p v-else-if="shown.length === 0" class="text-ink-soft">
              {{ text(project === null ? 'teams.empty' : 'teams.project.empty') }}
            </p>
            <ul v-else class="sheets" :aria-label="project?.name ?? team.name">
              <li
                v-for="board in shown"
                :key="board.id"
                class="item"
                @dragstart="drag($event, board)"
                @dragend="endDrag"
              >
                <BoardCard :board="board" v-on="actions" />
              </li>
            </ul>
          </BoardCommands>

          <div v-if="canManage" class="flex flex-col items-start gap-3 border-t border-line pt-6">
            <template v-if="isAsking">
              <p id="delete-team">{{ text('teams.deleteAsk', { team: team.name }) }}</p>
              <div role="group" aria-labelledby="delete-team" class="flex flex-wrap gap-2">
                <UButton
                  ref="cancel"
                  color="neutral"
                  variant="outline"
                  :label="text('common.cancel')"
                  @click="isAsking = false"
                />
                <UButton color="error" :label="text('teams.delete')" @click="erase" />
              </div>
            </template>
            <UButton
              v-else
              color="neutral"
              variant="ghost"
              class="-ms-3"
              :label="text('teams.delete')"
              @click="ask"
            />
          </div>

          <TeamForm v-if="dialog === 'team'" :team="team" @saved="changed" @close="dialog = null" />
          <TeamMembers
            v-if="dialog === 'members'"
            :team="team"
            @left="leave"
            @close="dialog = null"
          />
          <DialogFrame
            v-if="dialog === 'leaving' && currentMe"
            :title="text('teams.members.leave')"
            @close="dialog = null"
          >
            <LeavingQuestion
              :team="team"
              :person="currentMe.person"
              @gone="leave"
              @cancel="dialog = null"
            />
          </DialogFrame>
          <ProjectForm
            v-if="dialog === 'new_project' || (dialog === 'project' && project)"
            :team="team"
            :project="dialog === 'project' ? project : null"
            @saved="keepProject"
            @deleted="forgetProject"
            @close="dialog = null"
          />
        </template>
      </div>
    </main>
  </div>
</template>

<style scoped>
.sheets {
  display: grid;
  gap: var(--sr-spacing-6) var(--sr-spacing-5);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
}

/* Leaves out what is far away. The size keeps the scroll bar steady. */
.item {
  contain-intrinsic-size: auto 260px;
  content-visibility: auto;
  overflow-clip-margin: 40px;
}

.tab {
  display: flex;
  align-items: center;
  border-radius: var(--sr-rounded-sm);
  min-block-size: 40px;
  padding-inline: 12px;
}

.tab:hover {
  background: var(--sr-color-hover);
}

.tab[aria-current='page'] {
  background: var(--sr-color-active);
  color: var(--sr-color-on-active);
}

.tab.target {
  outline: 2px solid var(--sr-color-focus);
}

@media (pointer: coarse) {
  .tab {
    min-block-size: 44px;
  }
}
</style>
