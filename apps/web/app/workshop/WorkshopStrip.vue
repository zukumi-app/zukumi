<script setup lang="ts">
import type { TimeChange } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import AppIcon from '~/look/AppIcon.vue';
import StripBar from '~/look/StripBar.vue';
import type { Moment } from './current-time';
import { spokenDuration } from './duration';
import NextStepButton from './NextStepButton.vue';
import StepChoice from './StepChoice.vue';
import StripTime from './StripTime.vue';
import { createTimeUpSound } from './time-up-sound';
import TimeControls from './TimeControls.vue';
import { useAttempt } from './use-attempt';
import { useStrip } from './use-strip';
import type { Workshop } from './use-workshop';

/** Says above the board what everybody does now and for how long. */
const { workshop, mayControl, isAudible, isCounting } = defineProps<{
  workshop: Workshop;
  mayControl: boolean;
  /** Whether the person wants to hear the end of the time. */
  isAudible: boolean;
  /** The round counts down for everybody. Its seconds take the place of the time. */
  isCounting: boolean;
}>();
defineSlots<{ round?: () => unknown }>();

const text = useText();
const formats = useFormats();
const controls = useId();

const { state } = workshop;
const strip = useStrip(workshop.state, workshop.clock, tell);
const { isBusy, attempt, attemptBeside } = useAttempt();
/** Shows a long brief in full, and where the strip is narrow also what acts on the time. */
const isOpen = shallowRef(false);
const brief = useTemplateRef<HTMLElement>('brief');
/** Whether the brief has more lines than are shown. */
const isCut = shallowRef(false);

const phase = computed(() => {
  const activity = strip.value?.activity ?? 'open';
  return activity === 'open' ? null : text(`workshop.activity.${activity}`);
});
const hasControls = computed(() => mayControl && (strip.value?.time ?? null) !== null);

const hasActs = computed(
  () =>
    mayControl && ((strip.value?.step ?? null) !== null || (strip.value?.time ?? null) !== null),
);

/** Nothing but what acts on the time, which a narrow strip only shows on demand. */
const hasOnlyControls = computed(
  () => !isOpen.value && ((strip.value?.step ?? null) === null || state.value === null),
);

const observer = new ResizeObserver(() => {
  if (brief.value === null || isOpen.value) return;
  isCut.value = brief.value.scrollHeight > brief.value.clientHeight + 1;
});
watch(
  [brief, () => strip.value?.brief],
  ([element]) => {
    observer.disconnect();
    if (element !== null) observer.observe(element);
  },
  { flush: 'post' },
);

const sound = createTimeUpSound();

function tell(moment: Moment): void {
  // A round announces its start and its end in its own words.
  if (strip.value?.time?.of === 'round' && moment !== 'one_minute') {
    if (moment === 'over' && isAudible) sound.play();
    return;
  }
  announce(wordsFor(moment));
  if (moment === 'over' && isAudible) sound.play();
}

function wordsFor(moment: Moment): string {
  if (moment === 'one_minute') return text('workshop.said.oneMinute');
  if (moment === 'over') return text('workshop.said.over');
  const time = spokenDuration(strip.value?.time?.rest ?? 0, formats.value);
  return text('workshop.said.started', { time });
}

function change(what: TimeChange): void {
  void attempt(() => workshop.changeTime(what));
}

/** Every click counts, however fast they follow each other. */
function extend(what: TimeChange): void {
  void attemptBeside(() => workshop.changeTime(what));
}

function remove(): void {
  void attempt(() => workshop.removeTimer());
}

onMounted(() => {
  globalThis.addEventListener('pointerdown', sound.unlock, { once: true });
  globalThis.addEventListener('keydown', sound.unlock, { once: true });
});
onBeforeUnmount(() => {
  observer.disconnect();
  globalThis.removeEventListener('pointerdown', sound.unlock);
  globalThis.removeEventListener('keydown', sound.unlock);
  sound.close();
});
</script>

<template>
  <StripBar v-if="strip" :label="text('workshop.label')" data-area="strip">
    <div
      class="line flex max-w-full min-w-0 items-center gap-x-4"
      :class="{ open: isOpen && isCut }"
    >
      <div class="what flex min-w-0 items-center gap-x-4">
        <p v-if="phase" class="shrink-0 text-label">{{ phase }}</p>
        <StepChoice
          v-if="strip.step && mayControl && state"
          :workshop="workshop"
          :agenda="state.agenda"
          :label="text('workshop.step', strip.step)"
        />
        <p v-else-if="strip.step" class="shrink-0 text-small tabular-nums">
          {{ text('workshop.step', strip.step) }}
        </p>
        <div
          v-if="strip.brief"
          class="brief min-w-0 py-1.5"
          :class="{ beside: hasControls && !$slots['round'] }"
        >
          <p
            ref="brief"
            class="text-title text-balance break-words"
            :class="{ 'line-clamp-2': !isOpen }"
            :title="isCut && !isOpen ? strip.brief : undefined"
          >
            {{ strip.brief }}
          </p>
        </div>
      </div>
      <StripTime
        v-if="strip.time && !isCounting"
        :time="strip.time"
        :is-paused-shown="!mayControl"
      />
      <button
        v-if="isCut || hasControls"
        type="button"
        class="flex min-h-9 shrink-0 items-center gap-1 rounded-sm px-1 text-label pointer-coarse:min-h-11"
        :class="{ narrow: !isCut }"
        :aria-expanded="isOpen"
        :aria-controls="hasControls ? controls : undefined"
        @click="isOpen = !isOpen"
      >
        <span :class="{ 'sr-only': !isCut }">{{
          text(isCut ? 'board.more' : 'workshop.timer.title')
        }}</span>
        <AppIcon name="chevron" :class="{ 'rotate-180': isOpen }" />
      </button>
    </div>
    <!-- One line for both, so that a round takes two at most where there is room. -->
    <div
      v-if="hasActs || $slots['round']"
      class="flex flex-wrap items-center justify-center gap-x-3"
      :class="{ 'on-demand': hasOnlyControls && !$slots['round'] }"
    >
      <div
        v-if="hasActs"
        class="flex flex-wrap items-center justify-center"
        :class="{ 'on-demand': hasOnlyControls }"
      >
        <NextStepButton v-if="strip.step && state" :workshop="workshop" :state="state" />
        <TimeControls
          v-if="strip.time"
          :id="controls"
          class="controls justify-center"
          :class="{ open: isOpen }"
          :time="strip.time"
          :is-hidden="strip.activity === 'hidden'"
          :is-busy="isBusy"
          @change="change"
          @extend="extend"
          @remove="remove"
        />
      </div>
      <slot name="round" />
    </div>
  </StripBar>
</template>

<style scoped>
.narrow {
  display: none;
}

/* Two lines take the longest brief. */
.brief {
  max-inline-size: 600px;
}

/* Leaves room for the controls in the same line. */
.beside {
  max-inline-size: 320px;
}

/* One line with phase, brief and time, the controls on demand. */
@container strip (width < 520px) {
  .narrow {
    display: flex;
  }

  .what {
    flex-direction: column;
  }

  .beside {
    max-inline-size: none;
  }

  /* The whole brief needs the full width, everything else goes below it. */
  .line.open {
    flex-wrap: wrap;
    justify-content: center;
  }

  .line.open .what {
    flex-basis: 100%;
  }

  .controls:not(.open),
  .on-demand {
    display: none;
  }
}
</style>
