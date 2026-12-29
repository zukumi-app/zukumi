<script setup lang="ts">
import { limits, rightSchema, type Id, type Right } from '@zukumi/model';
import type { PersonRef, Project, ProjectAccess, Team } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import { useChoices } from '~/api/use-choices';
import DialogFrame from '~/look/DialogFrame.vue';
import SavingHint from '~/look/SavingHint.vue';
import { useProblem } from '~/notice/use-problem';
import { useSavingNotice } from '~/notice/use-saving-notice';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import {
  createProject,
  deleteProject,
  loadMembers,
  loadProjectAccess,
  renameProject,
  setProjectAccess,
} from './routes';
import { useStanding } from './use-standing';
import { useTeamProblem } from './use-team-problem';

/** A project of a team: its name, who has other access than the team, and its end. */
const { team, project = null } = defineProps<{ team: Team; project?: Project | null }>();
const emit = defineEmits<{ saved: [project: Project]; deleted: []; close: [] }>();

const text = useText();
const personName = usePersonName();
const teamProblemText = useTeamProblem();
/** Members can create projects, but not delete them, so they need to know who can. */
const problemText = (error: unknown) =>
  failureCode(error) === 'quota_exceeded'
    ? text('teams.project.full', { count: limits.projectsPerTeam })
    : teamProblemText(error);

const standing = useStanding()(team);
const usual = 'usual';
type ChosenRight = Right | typeof usual;

const name = shallowRef(project?.name ?? '');
const { problem, tell } = useProblem(problemText);
const isBusy = shallowRef(false);
const isAsking = shallowRef(false);
const cancel = useTemplateRef<{ $el: HTMLElement }>('cancel');
const members = shallowRef<readonly PersonRef[]>([]);
const entries = shallowRef<ProjectAccess['entries']>([]);
/** Why nobody can be shown. */
const accessProblem = shallowRef<unknown>(null);

const rightItems = computed(() => [
  { value: usual, label: text('teams.project.usual') } as const,
  ...rightSchema.options.toReversed().map((value) => ({
    value,
    label: text(`share.rights.${value}`),
  })),
]);
const rightOf = (person: Id): ChosenRight =>
  rights.waiting(person)?.right ??
  entries.value.find((entry) => entry.person.id === person)?.right ??
  usual;

async function attempt(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await action();
  } catch (error) {
    tell(error);
  } finally {
    isBusy.value = false;
  }
}

function save(): void {
  const chosen = name.value.trim();
  if (chosen === '') return;
  void attempt(async () => {
    const saved = await (project === null
      ? createProject(team.id, chosen)
      : renameProject(project.id, chosen));
    emit('saved', saved);
    emit('close');
  });
}

const rights = useChoices<{ readonly person: PersonRef; readonly right: ChosenRight }>(
  async (id, { person, right }) => {
    if (project === null) throw new Error('Only a project that exists has rights of its own.');
    await setProjectAccess(project.id, id, right === usual ? null : right);
    const others = entries.value.filter((entry) => entry.person.id !== id);
    entries.value = right === usual ? others : [...others, { person, right }];
  },
  tell,
);
useSavingNotice(rights, text('common.saving'));

function setRight(person: PersonRef, right: ChosenRight): void {
  problem.value = null;
  void rights.choose(person.id, { person, right });
}

async function ask(): Promise<void> {
  isAsking.value = true;
  await nextTick();
  cancel.value?.$el.focus();
}

/** A right that arrives afterwards would only be refused. */
function erase(): void {
  if (project === null || rights.isWaiting()) return;
  void attempt(async () => {
    await deleteProject(project.id);
    emit('deleted');
    emit('close');
  });
}

/** Holds nothing back, because the name can be changed without it. */
async function loadAccess(id: Id): Promise<void> {
  accessProblem.value = null;
  try {
    const [everybody, given] = await Promise.all([loadMembers(team.id), loadProjectAccess(id)]);
    entries.value = given;
    // Owners and admins have full access anyway.
    members.value = everybody
      .filter(({ role }) => role === 'member' || role === 'guest')
      .map(({ person }) => person);
  } catch (error) {
    accessProblem.value = error;
  }
}

if (project !== null && standing.mayManage) void loadAccess(project.id);
</script>

<template>
  <DialogFrame
    :title="project === null ? text('teams.project.create') : project.name"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-6">
      <form class="flex flex-wrap items-end gap-2" @submit.prevent="save">
        <UFormField :label="text('teams.project.name')" class="min-w-48 flex-1">
          <UInput
            v-model="name"
            required
            :autofocus="project === null"
            :maxlength="limits.projectNameCharacters"
            class="w-full"
          />
        </UFormField>
        <UButton
          type="submit"
          :label="text(project === null ? 'teams.project.save' : 'teams.project.rename')"
          :aria-disabled="isBusy"
        />
      </form>

      <div
        v-if="project && accessProblem !== null"
        role="alert"
        class="flex flex-col items-start gap-3"
      >
        <p>{{ problemText(accessProblem) }}</p>
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.retry')"
          @click="loadAccess(project.id)"
        />
      </div>
      <section v-if="members.length > 0" class="flex flex-col gap-2">
        <h3 class="text-label">{{ text('teams.project.access') }}</h3>
        <p class="text-small text-ink-soft">{{ text('teams.project.accessHint') }}</p>
        <ul class="flex flex-col gap-1">
          <li
            v-for="person in members"
            :key="person.id"
            class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1"
          >
            <PersonFigure
              :id="person.id"
              :color="person.color"
              :picture="person.picture"
              class="h-10"
            />
            <div class="min-w-14 flex-1">
              <p class="break-words">
                <bdi>{{ personName(person) }}</bdi>
              </p>
              <SavingHint :is-saving="rights.waiting(person.id) !== undefined" />
            </div>
            <USelect
              :model-value="rightOf(person.id)"
              :items="rightItems"
              :aria-label="text('share.right', { name: personName(person) })"
              class="min-w-44 shrink-0"
              @update:model-value="setRight(person, $event)"
            />
          </li>
        </ul>
      </section>

      <section
        v-if="project && standing.mayManage"
        class="flex flex-col items-start gap-3 border-t border-line pt-6"
      >
        <template v-if="isAsking">
          <p id="delete-project">{{ text('teams.project.deleteAsk') }}</p>
          <div role="group" aria-labelledby="delete-project" class="flex flex-wrap gap-2">
            <UButton
              ref="cancel"
              color="neutral"
              variant="outline"
              :label="text('common.cancel')"
              @click="isAsking = false"
            />
            <UButton
              color="error"
              :label="text('teams.project.delete')"
              :aria-disabled="isBusy || rights.isWaiting()"
              @click="erase"
            />
          </div>
        </template>
        <UButton
          v-else
          color="error"
          variant="outline"
          :label="text('teams.project.delete')"
          @click="ask"
        />
      </section>
    </div>
    <!-- Stays in sight, however long the list is. -->
    <template v-if="problem" #footer>
      <p role="alert">{{ problemText(problem) }}</p>
    </template>
  </DialogFrame>
</template>
