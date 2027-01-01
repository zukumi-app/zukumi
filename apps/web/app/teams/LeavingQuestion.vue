<script setup lang="ts">
import type { PersonRef, Team, TeamLeaving } from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import { loadLeaving, removeMember } from './routes';
import { useTeamProblem } from './use-team-problem';

/** Says what ends besides the membership, before somebody leaves the team or is removed. */
const { team, person } = defineProps<{ team: Team; person: PersonRef }>();
const emit = defineEmits<{ gone: []; cancel: [] }>();

const text = useText();
const formats = useFormats();
const personName = usePersonName();
const problemText = useTeamProblem();

const leaving = shallowRef<TeamLeaving | null>(null);
const problem = shallowRef<unknown>(null);
const isBusy = shallowRef(false);
const question = useTemplateRef<HTMLElement>('question');

const isMe = computed(() => person.id === currentMe.value?.person.id);
const lost = computed(() => {
  const { boards = [], projects = [] } = leaving.value ?? {};
  return namesOf([...boards, ...projects].filter(({ right }) => right !== 'none'));
});
const kept = computed(() => namesOf(leaving.value?.staying ?? []));

function namesOf(places: TeamLeaving['boards']): string {
  return new Intl.ListFormat(formats.value).format(places.map(({ name }) => name));
}

async function attempt(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await action();
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}

function load(): void {
  void attempt(async () => {
    leaving.value = await loadLeaving(team.id, person.id);
    await nextTick();
    question.value?.focus();
  });
}

function remove(): void {
  void attempt(async () => {
    await removeMember(team.id, person.id);
    emit('gone');
  });
}

load();
</script>

<template>
  <div class="flex flex-col gap-3 rounded-md bg-sunken p-4">
    <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
    <div
      v-if="leaving"
      ref="question"
      role="group"
      aria-labelledby="leaving"
      tabindex="-1"
      class="flex flex-col gap-3"
    >
      <div id="leaving" class="flex flex-col gap-1">
        <p>
          {{
            isMe
              ? text('teams.members.leaveAsk', { team: team.name })
              : text('teams.members.removeAsk', { name: personName(person) })
          }}
        </p>
        <p v-if="lost !== ''" class="break-words">
          {{ text('teams.members.loses', { names: lost }) }}
        </p>
        <p v-if="kept !== ''" class="break-words">
          {{ text('teams.members.keeps', { names: kept }) }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="emit('cancel')"
        />
        <UButton
          color="error"
          :label="text(isMe ? 'teams.members.leave' : 'teams.members.removeNow')"
          @click="remove"
        />
      </div>
    </div>
    <div v-else-if="problem">
      <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
    </div>
    <p v-else role="status" class="late text-ink-soft">{{ text('teams.loading') }}</p>
  </div>
</template>
