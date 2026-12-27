<script setup lang="ts">
import {
  limits,
  type BoardDetails,
  type Id,
  type Team,
  type TemplateAudience,
} from '@zukumi/model';
import { mayAdminister } from '~/administration/access';
import { failureCode } from '~/api/request';
import DialogFrame from '~/look/DialogFrame.vue';
import { showNotice } from '~/notice/notices';
import { currentMe } from '~/session/session';
import { loadTeams } from '~/teams/routes';
import { saveTemplate } from './routes';

/** Saves the board or one of its frames as a template. */
const { board, frames } = defineProps<{
  board: BoardDetails;
  frames: readonly { readonly id: Id; readonly name: string }[];
}>();
const emit = defineEmits<{ close: [] }>();

const text = useText();
const problemText = useProblemText();

/** Half of a character may stay at the end after shortening. */
const name = shallowRef(board.name.slice(0, limits.templateNameCharacters).replace(/\p{Cs}$/u, ''));
const wholeBoard = 'board';
const content = shallowRef(wholeBoard);
const audience = shallowRef('personal');
const teams = shallowRef<readonly Team[]>([]);
const isBusy = shallowRef(false);
const problem = shallowRef('');
// Stays the same for every attempt, so that a repeated one finds the template of the first.
const key = crypto.randomUUID();

const contents = computed(() => [
  { value: wholeBoard, label: text('templates.save.board') },
  ...frames.map((frame) => ({
    value: frame.id,
    label:
      frame.name === ''
        ? text('templates.save.unnamed')
        : text('templates.save.frame', { name: frame.name }),
  })),
]);
const audiences = computed(() => [
  { value: 'personal', label: text('templates.audience.personal') },
  ...teams.value.map((team) => ({
    value: team.id,
    label: text('templates.audience.team', { name: team.name }),
  })),
  ...(mayAdminister(currentMe.value?.role)
    ? [{ value: 'organization', label: text('templates.audience.organization') }]
    : []),
]);

function explain(error: unknown): string {
  switch (failureCode(error)) {
    case 'round_running':
      return text('templates.save.paused');
    case 'invalid_request':
      return text('templates.save.empty');
    case 'quota_exceeded':
      return text('templates.save.noRoom');
    case 'too_many_templates':
      return text('templates.save.tooMany', { limit: limits.templatesPerAudience });
    default:
      return problemText(error);
  }
}

function chosenAudience(): TemplateAudience {
  const { value } = audience;
  if (value === 'personal' || value === 'organization') return { type: value };
  return { type: 'team', team: value };
}

async function save(): Promise<void> {
  const chosen = name.value.trim();
  if (isBusy.value || chosen === '') return;
  isBusy.value = true;
  problem.value = '';
  try {
    const frame = content.value === wholeBoard ? null : content.value;
    await saveTemplate({ board: board.id, frame, name: chosen, audience: chosenAudience() }, key);
    showNotice({ text: text('templates.save.done', { name: chosen }) });
    emit('close');
  } catch (error) {
    problem.value = explain(error);
  } finally {
    isBusy.value = false;
  }
}

/** Without the teams, somebody can still save the template for themselves. */
async function offerTeams(): Promise<void> {
  try {
    teams.value = (await loadTeams()).filter(({ role }) => role !== null && role !== 'guest');
  } catch (error) {
    problem.value = problemText(error);
  }
}

void offerTeams();
</script>

<template>
  <DialogFrame :title="text('templates.save.title')" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <UFormField :label="text('templates.save.name')">
        <UInput
          v-model="name"
          required
          autofocus
          :maxlength="limits.templateNameCharacters"
          class="w-full"
        />
      </UFormField>
      <UFormField v-if="frames.length > 0" :label="text('templates.save.content')">
        <USelect v-model="content" :items="contents" class="w-full" />
      </UFormField>
      <UFormField :label="text('templates.save.audience')">
        <USelect v-model="audience" :items="audiences" class="w-full" />
      </UFormField>
      <p class="text-small text-ink-soft">{{ text('templates.save.hint') }}</p>
      <p v-if="problem" role="alert">{{ problem }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton type="submit" :label="text('templates.save.submit')" :disabled="isBusy" />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="emit('close')"
        />
      </div>
    </form>
  </DialogFrame>
</template>
