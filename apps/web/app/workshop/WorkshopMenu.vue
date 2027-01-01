<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { PersonRef, ToolName, WorkshopState } from '@zukumi/model/service';
import { useChoices } from '~/api/use-choices';
import AppIcon from '~/look/AppIcon.vue';
import { showNotice } from '~/notice/notices';
import PresentationStart from '~/presentation/PresentationStart.vue';
import type { Presentation } from '~/presentation/use-presentation';
import type { Voting } from '~/votes/use-voting';
import VoteStart from '~/votes/VoteStart.vue';
import type { VoteArea } from '~/votes/vote-area';
import ActionTile from './ActionTile.vue';
import BriefField from './BriefField.vue';
import type { Powers } from './control';
import { moderationOf } from './moderation';
import type { WorkshopExit } from './exits';
import ModeratorSection from './ModeratorSection.vue';
import TimerStart from './TimerStart.vue';
import ToolChoice from './ToolChoice.vue';
import WorkshopButton from './WorkshopButton.vue';
import NextStepButton from './NextStepButton.vue';
import { useAttempt, useWorkshopProblemText } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Everything the moderator needs. Others who may moderate find out here who is in charge. */
const {
  workshop,
  own,
  state,
  powers,
  present,
  mayName,
  mayHide,
  offersTurns,
  presentation,
  hasSlides,
  voting,
  reports,
  framesOf,
  countNotes,
} = defineProps<{
  workshop: Workshop;
  own: Id;
  state: WorkshopState;
  powers: Powers;
  present: readonly PersonRef[];
  /** Whether the person decides who may facilitate at all. */
  mayName: boolean;
  /** Whether a round can start now. */
  mayHide: boolean;
  offersTurns: boolean;
  presentation: Presentation;
  hasSlides: boolean;
  voting: Voting;
  /** How many objects somebody has reported, `null` if that is not known. */
  reports: number | null;
  /** Asked for when the menu opens. */
  framesOf: () => readonly VoteArea[];
  countNotes: () => number;
}>();
const emit = defineEmits<{ leave: [to: WorkshopExit] }>();
const text = useText();
const { isBusy, attempt } = useAttempt();
const explain = useWorkshopProblemText();

const isOpen = shallowRef(false);
/** What is being prepared takes the place of the menu. */
const prepared = shallowRef<'timer' | 'vote' | null>(null);
/** Decided when the menu opens, so that a new report moves nothing below the pointer. */
const hasReports = shallowRef(false);
const frames = shallowRef<readonly VoteArea[]>([]);
const canSort = shallowRef(false);
/** Typed but not sent yet. A click beside the menu must not take it away. */
const brief = shallowRef<string | null>(null);
const question = shallowRef('');
const hasUnsent = computed(() => brief.value !== null || question.value.trim() !== '');
const content = useTemplateRef<HTMLElement>('content');
watch(isOpen, (opens) => {
  if (!opens) {
    prepared.value = null;
    return;
  }
  hasReports.value = reports !== 0;
  frames.value = framesOf();
  canSort.value = countNotes() > 1;
});
const moderation = computed(() => moderationOf(state, own, powers));

const toolChoices = useChoices(
  (_key, tools: ToolName[] | null) => workshop.change({ tools }),
  (error) => {
    showNotice({ text: explain(error) });
  },
);
/** What has just been chosen counts at once, because the next choice adds to it. */
const tools = computed(() => {
  const waiting = toolChoices.waiting('tools');
  return waiting === undefined ? state.tools : waiting;
});
/**
 * Needed less often than what starts something. Calling everybody is there with nobody to call as
 * well, because somebody who arrives must not move the buttons below.
 */
const further = computed(() => [
  { to: 'summon' as const, label: text('follow.summon'), isIdle: present.length === 0 },
  ...(mayHide
    ? [{ to: 'sort' as const, label: text('notes.next.sort'), isIdle: !canSort.value }]
    : []),
  ...(offersTurns ? [{ to: 'turns' as const, label: text('workshop.turns') }] : []),
  ...(state.vote !== null && state.vote.result !== null
    ? [{ to: 'ranking' as const, label: text('vote.ranking') }]
    : []),
  ...(hasSlides || presentation.presenter.value !== null
    ? [{ to: 'notes' as const, label: text('presentation.notes.title') }]
    : []),
]);

async function prepareTimer(): Promise<void> {
  prepared.value = 'timer';
  await nextTick();
  content.value?.querySelector<HTMLElement>('form button')?.focus();
}

async function goBack(): Promise<void> {
  const from = prepared.value;
  prepared.value = null;
  await nextTick();
  content.value?.querySelector<HTMLElement>(`[data-action="${String(from)}"]`)?.focus();
}

/** Whoever starts something wants to see the board again. */
async function startTimer(durationMs: number): Promise<void> {
  if (await attempt(() => workshop.startTimer(durationMs))) isOpen.value = false;
}

function leave(to: WorkshopExit): void {
  isOpen.value = false;
  emit('leave', to);
}

defineExpose({
  open: () => {
    isOpen.value = true;
  },
});
</script>

<template>
  <!-- Opens away from the middle, where the strip is. -->
  <UPopover
    v-if="powers.mayModerate"
    v-model:open="isOpen"
    :content="{ align: 'start', alignOffset: 48 }"
  >
    <!-- The button carries the mark, because the fields are gone while the menu is closed. -->
    <WorkshopButton :reports="reports" :data-unsent="hasUnsent ? '' : undefined" />
    <template #content>
      <div
        ref="content"
        class="flex max-h-(--reka-popover-content-available-height) w-104 max-w-[calc(100vw-24px)] flex-col gap-4 overflow-y-auto p-4"
      >
        <template v-if="prepared !== null">
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="-ms-2 grid size-9 shrink-0 place-items-center rounded-sm hover:bg-hover pointer-coarse:size-11"
              :aria-label="text('workshop.back')"
              @click="goBack"
            >
              <AppIcon name="arrow" class="rotate-180 rtl:rotate-0" />
            </button>
            <h2 class="text-title">
              {{ text(prepared === 'timer' ? 'workshop.timer.title' : 'vote.title') }}
            </h2>
          </div>
          <TimerStart v-if="prepared === 'timer'" :is-busy="isBusy" @start="startTimer" />
          <VoteStart
            v-else
            v-model:question="question"
            :voting="voting"
            :clock="workshop.clock"
            :frames="frames"
            @started="isOpen = false"
          />
        </template>
        <template v-else>
          <div v-if="hasReports">
            <UButton
              color="neutral"
              variant="outline"
              :label="
                reports === null ? text('reports.look') : text('reports.open', { count: reports })
              "
              @click="leave('reports')"
            />
          </div>
          <template v-if="powers.mayControl">
            <div class="grid grid-cols-2 gap-2">
              <ActionTile
                icon="workshop"
                data-action="timer"
                :label="text('workshop.timer.start')"
                @click="prepareTimer"
              />
              <ActionTile
                v-if="!voting.isOpen.value"
                icon="vote"
                data-action="vote"
                :label="text('vote.start')"
                @click="prepared = 'vote'"
              />
              <ActionTile
                v-if="mayHide"
                icon="hidden"
                :label="text('rounds.open')"
                @click="leave('hide')"
              />
              <PresentationStart
                :presentation="presentation"
                :has-slides="hasSlides"
                @close="isOpen = false"
              />
            </div>
            <div class="flex flex-wrap gap-2 empty:hidden">
              <UButton
                v-for="{ to, label, isIdle = false } in further"
                :key="to"
                color="neutral"
                variant="outline"
                :label="label"
                :disabled="isIdle"
                @click="leave(to)"
              />
            </div>
          </template>
          <div class="flex flex-col gap-3 border-t border-line pt-4">
            <template v-if="powers.mayControl">
              <BriefField v-model:draft="brief" :workshop="workshop" :brief="state.brief" />
              <ToolChoice :tools="tools" @change="toolChoices.choose('tools', $event)" />
            </template>
            <section class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-label">{{ text('agenda.title') }}</h2>
              <div class="flex flex-wrap items-center gap-2">
                <NextStepButton v-if="powers.mayControl" :workshop="workshop" :state="state" />
                <UButton
                  color="neutral"
                  variant="outline"
                  :label="text(state.agenda.steps.length === 0 ? 'agenda.prepare' : 'agenda.edit')"
                  @click="leave('agenda')"
                />
              </div>
            </section>
            <ModeratorSection
              :workshop="workshop"
              :own="own"
              :moderation="moderation"
              :present="present"
              :may-name="mayName"
              @name="leave('facilitators')"
            />
            <div v-if="powers.mayControl && state.moderator">
              <UButton
                color="neutral"
                variant="ghost"
                class="-ms-3"
                :label="text('workshop.finish')"
                @click="leave('finish')"
              />
            </div>
          </div>
        </template>
      </div>
    </template>
  </UPopover>
</template>
