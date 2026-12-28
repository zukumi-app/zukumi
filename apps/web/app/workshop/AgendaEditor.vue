<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { AgendaStep, WorkshopState } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import AppIcon from '~/look/AppIcon.vue';
import { showNotice } from '~/notice/notices';
import type { VoteArea } from '~/votes/vote-area';
import { isComplete, moved, newStep, withStep, type AgendaDraft } from './agenda';
import AgendaStepForm from './AgendaStepForm.vue';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Prepares the steps of a workshop. Nobody else sees anything before it is saved. */
const { workshop, state, frames, draft } = defineProps<{
  workshop: Workshop;
  state: WorkshopState;
  frames: readonly VoteArea[];
  /** To go on with, `null` for what is saved. */
  draft: AgendaDraft | null;
}>();
/** Names what has not been saved, `null` if there is nothing. */
const emit = defineEmits<{ close: [unsaved: AgendaDraft | null] }>();
const text = useText();
const { isBusy, attempt } = useAttempt();

/** What the draft is based on. */
let basis = draft?.basis ?? state.agenda.steps;
const steps = shallowRef<readonly AgendaStep[]>(draft?.steps ?? basis);
const list = useTemplateRef<HTMLElement>('list');
const canSave = computed(() => steps.value.every(isComplete));

function areSame(one: readonly AgendaStep[], other: readonly AgendaStep[]): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

async function add(): Promise<void> {
  steps.value = [...steps.value, newStep(crypto.randomUUID())];
  await nextTick();
  list.value?.querySelector<HTMLInputElement>('li:last-child input')?.focus();
}

function change(step: AgendaStep): void {
  steps.value = withStep(steps.value, step);
}

/** Whoever saves again after reading that somebody else was faster wants the own steps. */
async function send(version: number): Promise<void> {
  try {
    await workshop.saveAgenda(steps.value, version);
  } catch (error) {
    if (failureCode(error) === 'version_mismatch')
      basis = workshop.state.value?.agenda.steps ?? basis;
    throw error;
  }
}

async function save(): Promise<void> {
  // A timer started meanwhile does no harm, only other steps would be lost.
  if (!areSame(state.agenda.steps, basis)) {
    basis = state.agenda.steps;
    showNotice({ text: text('agenda.changed') });
    return;
  }
  const refusal = { version_mismatch: text('agenda.changed') };
  if (await attempt(() => send(state.version), refusal)) emit('close', null);
}

function close(): void {
  // Saving closes it by itself, and if that fails the steps are still needed.
  if (isBusy.value) return;
  emit('close', areSame(steps.value, basis) ? null : { steps: steps.value, basis });
}
</script>

<template>
  <USlideover open :title="text('agenda.title')" @update:open="close">
    <template #body>
      <form class="flex flex-col gap-4" @submit.prevent="save">
        <p v-if="steps.length === 0" class="text-ink-soft">{{ text('agenda.empty') }}</p>
        <ol ref="list" class="flex flex-col gap-4">
          <li
            v-for="(step, index) in steps"
            :key="step.id"
            class="flex flex-col gap-3 border-b border-line pb-4"
          >
            <div class="flex items-center gap-1">
              <h2 class="flex-1 text-label">
                {{ text('workshop.step', { number: index + 1, count: steps.length }) }}
              </h2>
              <UButton
                color="neutral"
                variant="ghost"
                :aria-label="text('agenda.up', { number: index + 1 })"
                :disabled="index === 0"
                @click="steps = moved(steps, step.id, -1)"
              >
                <AppIcon name="chevron" class="rotate-180" />
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                :aria-label="text('agenda.down', { number: index + 1 })"
                :disabled="index === steps.length - 1"
                @click="steps = moved(steps, step.id, 1)"
              >
                <AppIcon name="chevron" />
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                :aria-label="text('agenda.remove', { number: index + 1 })"
                @click="steps = steps.filter(({ id }) => id !== step.id)"
              >
                <AppIcon name="trash" />
              </UButton>
            </div>
            <AgendaStepForm :step="step" :frames="frames" @change="change" />
          </li>
        </ol>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            :label="text('agenda.add')"
            :disabled="steps.length >= limits.agendaSteps"
            @click="add"
          />
          <UButton type="submit" :label="text('agenda.save')" :disabled="isBusy || !canSave" />
        </div>
      </form>
    </template>
  </USlideover>
</template>
