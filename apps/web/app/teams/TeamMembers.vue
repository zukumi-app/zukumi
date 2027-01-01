<script setup lang="ts">
import type { TeamRole } from '@zukumi/model';
import type { PersonRef, Team, TeamMembers as MemberList } from '@zukumi/model/service';
import { withoutAccess } from '~/access/access';
import { loadPersons } from '~/api/routes';
import { useChoices } from '~/api/use-choices';
import DialogFrame from '~/look/DialogFrame.vue';
import SavingHint from '~/look/SavingHint.vue';
import { useProblem } from '~/notice/use-problem';
import { useSavingNotice } from '~/notice/use-saving-notice';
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
const { problem, tell } = useProblem(problemText);

const members = shallowRef<readonly Member[] | null>(null);
/** Of the organisation. They can be nothing else in a team. */
const guests = shallowRef<ReadonlySet<PersonRef['id']>>(new Set());
const persons = shallowRef<readonly PersonRef[]>([]);
const chosen = shallowRef<string | undefined>();
const going = shallowRef<PersonRef | null>(null);
const choice = useTemplateRef<{ triggerRef: HTMLElement | undefined }>('choice');
const list = useTemplateRef<HTMLElement>('list');

const me = computed(() => currentMe.value?.person.id);
const standingOf = useStanding();
const standing = computed(() => standingOf(team));
const roleItemsFor = ({ person }: Member) =>
  (['owner', 'admin', 'member', 'guest'] as const)
    .filter((role) => role !== 'owner' || standing.value.mayDecide)
    .filter((role) => role === 'guest' || !guests.value.has(person.id))
    .map((value) => ({ value, label: text(`role.${value}`) }));
const candidates = computed(() => {
  const known = (members.value ?? []).map(({ person }) => person.id);
  return withoutAccess(persons.value, known, locale.value).map((person) => ({
    value: person.id,
    label: personName(person),
  }));
});
const mayChange = ({ role }: Member) =>
  standing.value.mayManage && (role !== 'owner' || standing.value.mayDecide);

async function load(): Promise<void> {
  problem.value = null;
  try {
    const loaded = await loadMembers(team.id);
    guests.value = new Set(loaded.guests);
    members.value = loaded.members;
    if (standing.value.mayManage) persons.value = await loadPersons();
  } catch (error) {
    tell(error);
  }
}

const roles = useChoices(async (id, role: TeamRole) => {
  await setMember(team.id, id, role);
  const known = members.value ?? [];
  if (known.some(({ person }) => person.id === id)) {
    members.value = known.map((member) => (member.person.id === id ? { ...member, role } : member));
    return;
  }
  const person = persons.value.find((candidate) => candidate.id === id);
  if (person !== undefined) members.value = [...known, { person, role }];
}, tell);
useSavingNotice(roles, text('common.saving'));
const isSaving = (person: PersonRef['id'] | undefined): boolean =>
  person !== undefined && roles.waiting(person) !== undefined;

function give(person: PersonRef['id'], role: TeamRole): Promise<boolean> {
  problem.value = null;
  return roles.choose(person, role);
}

/** The button disappears with the choice, so the focus moves to the next one. */
async function add(): Promise<void> {
  const person = persons.value.find(({ id }) => id === chosen.value);
  if (person === undefined) return;
  if (!(await give(person.id, guests.value.has(person.id) ? 'guest' : 'member'))) return;
  // Meanwhile the next person may have been chosen.
  if (chosen.value !== person.id) return;
  chosen.value = undefined;
  await nextTick();
  (choice.value?.triggerRef ?? list.value)?.focus();
}

/** A role that arrives after the removal would bring the person back. */
function askToRemove(person: PersonRef): void {
  if (!isSaving(person.id)) going.value = person;
}

function finish(person: PersonRef): void {
  going.value = null;
  if (person.id === me.value) emit('left');
  else members.value = (members.value ?? []).filter((member) => member.person.id !== person.id);
}

void load();
</script>

<template>
  <DialogFrame :title="text('teams.members.title', { team: team.name })" @close="emit('close')">
    <div class="flex flex-col gap-6">
      <div v-if="problem && members === null" role="alert" class="flex flex-col items-start gap-3">
        <p>{{ problemText(problem) }}</p>
        <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
      </div>
      <p v-else-if="members === null" role="status" class="late text-ink-soft">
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
          <PersonFigure
            :id="member.person.id"
            :name="member.person.name"
            :color="member.person.color"
            :picture="member.person.picture"
            class="h-10"
          />
          <div class="min-w-14 flex-1">
            <p class="break-words">
              <bdi>{{ personName(member.person) }}</bdi>
            </p>
            <SavingHint :is-saving="isSaving(member.person.id)" />
          </div>
          <USelect
            v-if="mayChange(member)"
            :model-value="roles.waiting(member.person.id) ?? member.role"
            :disabled="going?.id === member.person.id"
            :items="roleItemsFor(member)"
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
            :aria-disabled="isSaving(member.person.id)"
            @click="askToRemove(member.person)"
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
            v-bind="chosen === undefined ? {} : { modelValue: chosen }"
            value-key="value"
            :items="candidates"
            :placeholder="text('teams.members.choose')"
            :search-input="{ placeholder: text('teams.members.search') }"
            class="w-full"
            @update:model-value="chosen = $event"
          >
            <template #empty>{{ text('teams.members.noMatch') }}</template>
          </USelectMenu>
        </UFormField>
        <UButton v-if="chosen" type="submit" :label="text('teams.members.addNow')" />
        <SavingHint class="basis-full" :is-saving="isSaving(chosen)" />
      </form>
    </div>
    <!-- Stays in sight, however long the list is. -->
    <template v-if="problem && members" #footer>
      <p role="alert">{{ problemText(problem) }}</p>
    </template>
  </DialogFrame>
</template>
