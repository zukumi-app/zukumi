<script setup lang="ts">
import {
  type PersonRef,
  type Team,
  type TeamMembers as MemberList,
  type TeamRole,
} from '@zukumi/model';
import { withoutAccess } from '~/access/access';
import { loadPersons } from '~/api/routes';
import DialogFrame from '~/look/DialogFrame.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import LeavingQuestion from './LeavingQuestion.vue';
import { loadMembers, setMember } from './routes';
import { useStanding } from './use-standing';
import { useTeamProblem } from './use-team-problem';

type Member = MemberList['members'][number];

const { team } = defineProps<{ team: Team }>();
const emit = defineEmits<{ left: []; close: [] }>();

const { locale } = useI18n();
const text = useText();
const personName = usePersonName();
const problemText = useTeamProblem();

const members = shallowRef<readonly Member[] | null>(null);
const persons = shallowRef<readonly PersonRef[]>([]);
const problem = shallowRef<unknown>(null);
const isBusy = shallowRef(false);
const chosen = shallowRef<string | undefined>();
const going = shallowRef<PersonRef | null>(null);
const choice = useTemplateRef<{ triggerRef: HTMLElement | undefined }>('choice');
const list = useTemplateRef<HTMLElement>('list');

const me = computed(() => currentMe.value?.person.id);
const standingOf = useStanding();
const standing = computed(() => standingOf(team));
const roleItems = computed(() =>
  (['owner', 'admin', 'member', 'guest'] as const)
    .filter((role) => role !== 'owner' || standing.value.mayDecide)
    .map((value) => ({ value, label: text(`role.${value}`) })),
);
const candidates = computed(() => {
  const known = (members.value ?? []).map(({ person }) => person.id);
  return withoutAccess(persons.value, known, locale.value).map((person) => ({
    value: person.id,
    label: personName(person),
  }));
});
const mayChange = ({ role }: Member) =>
  standing.value.mayManage && (role !== 'owner' || standing.value.mayDecide);

async function attempt(action: () => Promise<void>): Promise<boolean> {
  if (isBusy.value) return false;
  isBusy.value = true;
  problem.value = null;
  try {
    await action();
    return true;
  } catch (error) {
    problem.value = error;
    return false;
  } finally {
    isBusy.value = false;
  }
}

async function read(): Promise<void> {
  members.value = await loadMembers(team.id);
}

function load(): void {
  void attempt(async () => {
    await read();
    if (standing.value.mayManage) persons.value = await loadPersons();
  });
}

function give(person: PersonRef['id'], role: TeamRole): Promise<boolean> {
  return attempt(async () => {
    await setMember(team.id, person, role);
    await read();
  });
}

/** The button disappears with the choice, so the focus moves to the next one. */
async function add(): Promise<void> {
  const person = persons.value.find(({ id }) => id === chosen.value);
  if (person === undefined) return;
  if (!(await give(person.id, 'member'))) return;
  chosen.value = undefined;
  await nextTick();
  (choice.value?.triggerRef ?? list.value)?.focus();
}

async function finish(person: PersonRef): Promise<void> {
  going.value = null;
  if (person.id === me.value) emit('left');
  else await attempt(read);
}

load();
</script>

<template>
  <DialogFrame :title="text('teams.members.title', { team: team.name })" @close="emit('close')">
    <div class="flex flex-col gap-6">
      <div v-if="problem && members === null" role="alert" class="flex items-center gap-3">
        <p class="flex-1">{{ problemText(problem) }}</p>
        <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
      </div>
      <p v-else-if="members === null" role="status" class="late">
        {{ text('teams.members.loading') }}
      </p>

      <LeavingQuestion
        v-if="going"
        :key="going.id"
        :team="team"
        :person="going"
        @gone="finish(going)"
        @cancel="going = null"
      />

      <ul
        v-if="members"
        ref="list"
        tabindex="-1"
        :aria-label="text('teams.members.list')"
        class="flex flex-col gap-1"
      >
        <li
          v-for="member in members"
          :key="member.person.id"
          class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1"
        >
          <PersonFigure :id="member.person.id" :color="member.person.color" class="h-10" />
          <span class="min-w-14 flex-1 break-words">{{ personName(member.person) }}</span>
          <USelect
            v-if="mayChange(member)"
            :model-value="member.role"
            :items="roleItems"
            :aria-label="text('teams.members.role', { name: personName(member.person) })"
            class="min-w-36 shrink-0"
            @update:model-value="give(member.person.id, $event)"
          />
          <span v-else class="text-small text-ink-soft">{{ text(`role.${member.role}`) }}</span>
          <UButton
            v-if="member.person.id === me || mayChange(member)"
            color="neutral"
            variant="ghost"
            class="ms-auto max-sm:-me-3"
            :label="text(member.person.id === me ? 'teams.members.leave' : 'teams.members.remove')"
            :aria-label="
              member.person.id === me
                ? text('teams.members.leave')
                : text('teams.members.removeName', { name: personName(member.person) })
            "
            @click="going = member.person"
          />
        </li>
      </ul>

      <form
        v-if="candidates.length > 0"
        class="flex flex-wrap items-end gap-2 border-t border-line pt-6"
        @submit.prevent="add"
      >
        <UFormField :label="text('teams.members.add')" class="min-w-48 flex-1">
          <USelectMenu
            ref="choice"
            v-model="chosen"
            value-key="value"
            :items="candidates"
            :placeholder="text('teams.members.choose')"
            :search-input="{ placeholder: text('teams.members.search') }"
            class="w-full"
          >
            <template #empty>{{ text('teams.members.noMatch') }}</template>
          </USelectMenu>
        </UFormField>
        <UButton v-if="chosen" type="submit" :label="text('teams.members.addNow')" />
      </form>
    </div>
    <!-- Stays in sight, however long the list is. -->
    <template v-if="problem && members" #footer>
      <p role="alert">{{ problemText(problem) }}</p>
    </template>
  </DialogFrame>
</template>
