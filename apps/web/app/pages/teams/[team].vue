<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { BoardSummary, PlaceChoice, Project, Team } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import AppIcon from '~/look/AppIcon.vue';
import AppMascot from '~/look/AppMascot.vue';
import { showNotice } from '~/notice/notices';
import BoardCommands from '~/overview/BoardCommands.vue';
import BoardSections from '~/overview/BoardSections.vue';
import { readChoice, writeChoice, type BoardChoice } from '~/overview/choice';
import { useNewBoard } from '~/overview/use-new-board';
import { keptListPlace, useListPlace } from '~/overview/use-list-place';
import { useBoards } from '~/overview/useBoards';
import { currentMe } from '~/session/session';
import { deleteTeam, loadProjects, loadTeam } from '~/teams/routes';
import { endDrag, startDrag } from '~/teams/dragged-board';
import PlaceLayout from '~/teams/PlaceLayout.vue';
import TeamMark from '~/teams/TeamMark.vue';
import { useStanding } from '~/teams/use-standing';
import { byProjectName, dropTeam } from '~/teams/use-teams';
import { useTeamProblem } from '~/teams/use-team-problem';

defineOptions({ name: 'TeamPage' });

definePageMeta({ areas: ['teams'], key: (route) => String(route.params['team']) });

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

const id = String(route.params['team']);
const team = shallowRef<Team | null>(null);
const projects = shallowRef<readonly Project[]>([]);
const problem = shallowRef<unknown>(null);
const dialog = shallowRef<'team' | 'members' | 'leaving' | 'new_project' | 'project' | null>(null);
const isAsking = shallowRef(false);
const heading = useTemplateRef<HTMLElement>('heading');
const cancel = useTemplateRef<{ $el: HTMLElement }>('cancel');

const { isCreating, create } = useNewBoard();

const sorted = computed(() => projects.value.toSorted(byProjectName(locale.value)));
/** The address names the project, so that a link leads to it. */
const project = computed(
  () => projects.value.find((candidate) => candidate.id === route.query['project']) ?? null,
);
const choice = computed(() => readChoice(route.query));
const listPlace = keptListPlace();
const boards = useBoards(
  () => ({ team: id, ...(project.value !== null && { project: project.value.id }) }),
  () => choice.value,
  listPlace?.pages,
);
const { list, isArriving } = boards;
useListPlace(
  () => list.value,
  listPlace,
  () => team.value !== null && !isArriving.value,
);
const isEmpty = computed(() => list.value.state === 'ready' && list.value.visited.length === 0);
/** The field above the boards finds them. While they load, the link must not come and go. */
const hasSearch = computed(
  () =>
    problem.value === null &&
    (team.value === null ||
      list.value.state === 'loading' ||
      (list.value.state === 'ready' && !isEmpty.value)),
);
const standingOf = useStanding();
const standing = computed(() => (team.value === null ? null : standingOf(team.value)));
const canWork = computed(() => standing.value?.mayWork === true);
const canAddBoards = computed(() => standing.value?.mayAddBoards === true);
const canManage = computed(() => standing.value?.mayManage === true);

async function load(): Promise<void> {
  problem.value = null;
  const isProjectNamed = route.query['project'] !== undefined;
  if (!isProjectNamed) void boards.load();
  try {
    const loaded = await loadTeam(id);
    // Guests of the organisation see the boards they are invited to, but not how the team is organised.
    if (standingOf(loaded).seesInside) projects.value = await loadProjects(id);
    team.value = loaded;
    // Otherwise the project that has just been found loads its boards by itself.
    if (isProjectNamed && project.value === null) void boards.load();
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
  // Its boards stay in the team.
  await showProject(null);
}

function choose(change: Partial<BoardChoice>): void {
  void router.replace({
    query: { ...route.query, ...writeChoice({ ...choice.value, ...change }) },
  });
}

watch(() => project.value?.id, boards.load);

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

const commands = useTemplateRef<{
  drop: (board: BoardSummary, place: PlaceChoice) => Promise<void>;
}>('commands');
function drop(board: BoardSummary, place: PlaceChoice): void {
  void commands.value?.drop(board, place);
}

useHead({ title: () => team.value?.name ?? text('app.name') });
void load();
</script>

<template>
  <PlaceLayout
    :name="project?.name ?? team?.name ?? text('overview.myOverview')"
    :team="id"
    :projects="sorted"
    :project="project?.id ?? null"
    :is-loading="problem === null && (team === null || isArriving)"
    :has-search="hasSearch"
    @drop="drop"
  >
    <div v-if="problem" role="alert" class="flex flex-col items-start gap-3">
      <AppMascot v-if="failureCode(problem) === 'offline'" pose="offline" class="size-25" />
      <h1 class="text-title">{{ problemText(problem) }}</h1>
      <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
    </div>
    <p v-else-if="team === null" role="status" class="late text-ink-soft">
      {{ text('teams.loading') }}
    </p>

    <template v-else>
      <div class="flex flex-wrap items-center gap-3">
        <TeamMark :team="team" class="size-9!" />
        <h1 ref="heading" tabindex="-1" class="min-w-0 text-display break-words">
          <bdi>{{ team.name }}</bdi>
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
            v-if="canAddBoards"
            :label="text('overview.newBoard')"
            :disabled="isCreating"
            @click="create({ type: 'team', team: id, project: project?.id ?? null })"
          >
            <template #leading><AppIcon name="add" /></template>
          </UButton>
        </div>
      </div>

      <BoardCommands
        ref="commands"
        v-slot="{ actions }"
        :state="boards"
        @gone="heading?.focus({ preventScroll: true })"
      >
        <div
          v-if="standing?.seesInside && canWork"
          role="group"
          :aria-label="text('teams.project.list')"
          class="-mx-3 flex flex-wrap items-center gap-1"
        >
          <UButton
            v-if="project"
            color="neutral"
            variant="ghost"
            :label="text('teams.project.change')"
            @click="dialog = 'project'"
          />
          <UButton
            color="neutral"
            variant="ghost"
            :label="text('teams.project.create')"
            @click="dialog = 'new_project'"
          >
            <template #leading><AppIcon name="add" /></template>
          </UButton>
        </div>

        <AppMascot v-if="isEmpty" pose="empty" class="size-25" />
        <p v-if="list.state === 'loading'" role="status" class="late text-ink-soft">
          {{ text('overview.loading') }}
        </p>
        <div
          v-else-if="list.state === 'failed'"
          role="alert"
          class="flex flex-col items-start gap-3"
        >
          <AppMascot v-if="failureCode(list.error) === 'offline'" pose="offline" class="size-25" />
          <h2 class="text-label">{{ text('overview.errorTitle') }}</h2>
          <p>{{ problemText(list.error) }}</p>
          <UButton
            color="neutral"
            variant="outline"
            :label="text('common.retry')"
            @click="boards.load"
          />
        </div>
        <p v-else-if="isEmpty" class="text-ink-soft">
          {{ text(project === null ? 'teams.empty' : 'teams.project.empty') }}
        </p>
        <BoardSections
          v-else
          :state="boards"
          :choice="choice"
          :filters="['all', 'favorites']"
          v-on="actions"
          @choose="choose"
          @drag="startDrag"
          @dragend="endDrag"
        />
      </BoardCommands>

      <div
        v-if="canManage"
        class="flex flex-col items-start gap-3 border-t border-line pt-6"
        :class="{ invisible: isArriving }"
      >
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
      <TeamMembers v-if="dialog === 'members'" :team="team" @left="leave" @close="dialog = null" />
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
  </PlaceLayout>
</template>
