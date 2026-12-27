<script setup lang="ts">
import { limits, type AgendaStep, type WorkshopState } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import { showNotice } from '~/notice/notices';
import type { VoteArea } from '~/votes/VoteStart.vue';
import { isComplete, moved, newStep, withStep } from './agenda';
import AgendaStepForm from './AgendaStepForm.vue';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Prepares the steps of a workshop. Nobody else sees anything before it is saved. */
const { workshop, state, frames } = defineProps<{
  workshop: Workshop;
  state: WorkshopState;
  frames: readonly VoteArea[];
}>();
const emit = defineEmits<{ close: [] }>();
const text = useText();
const { isBusy, attempt } = useAttempt();

/** What the draft is based on. */
const { steps: saved } = state.agenda;
const steps = shallowRef<readonly AgendaStep[]>(saved);
const list = useTemplateRef<HTMLElement>('list');
const canSave = computed(() => steps.value.every(isComplete));

async function add(): Promise<void> {
  steps.value = [...steps.value, newStep(crypto.randomUUID())];
  await nextTick();
  list.value?.querySelector<HTMLInputElement>('li:last-child input')?.focus();
}

function change(step: AgendaStep): void {
  steps.value = withStep(steps.value, step);
}

async function save(): Promise<void> {
  // A timer started meanwhile does no harm, only other steps would be lost.
  if (JSON.stringify(state.agenda.steps) !== JSON.stringify(saved)) {
    showNotice({ text: text('agenda.changed') });
    return;
  }
  const refusal = { version_mismatch: text('agenda.changed') };
  const { version } = state;
  if (await attempt(() => workshop.saveAgenda(steps.value, version), refusal)) emit('close');
}
</script>

<template>
  <USlideover :open="true" :title="text('agenda.title')" @update:open="emit('close')">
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
