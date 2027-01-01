<script setup lang="ts">
import { announce } from '~/announce/announcer';
import StripBar from '~/look/StripBar.vue';
import StripButton from '~/look/StripButton.vue';
import type { RoundMoment } from './round-moment';
import { useNotesAhead, type NotesAheadPorts } from './use-notes-ahead';

/** Everybody counts down together. Nothing else is said until the texts appear. */
const { moment, board, loadAhead, isLed, mayControl, isBusy, isLive } = defineProps<
  Pick<NotesAheadPorts, 'board' | 'loadAhead'> & {
    moment: RoundMoment;
    /** Whether somebody else decides what the person sees. */
    isLed: boolean;
    mayControl: boolean;
    isBusy: boolean;
    /** Without a connection nobody here knows whether the notes have been revealed. */
    isLive: boolean;
  }
>();
const emit = defineEmits<{ continue: [] }>();
const text = useText();
const buttons = useTemplateRef<HTMLElement>('buttons');

const { offer, keepOwnPlace, focusBoard } = useNotesAhead({
  moment: () => moment,
  board,
  loadAhead,
  isLed: () => isLed,
});
/** Keeps its room, so that no other button moves under the pointer. */
const hasOffered = shallowRef(false);
watch(offer, (now) => {
  if (now !== null) hasOffered.value = true;
});

/** The words around the number, in the order of the language. */
const words = computed(() => {
  const { count } = moment;
  if (count === null) return null;
  const [before = '', after = ''] = text('rounds.countdown', { count }).split(String(count));
  return { before, count, after };
});

const isOverdue = computed(() => isLive && moment.isOverdue);
watch(isOverdue, (now) => {
  if (now) announce(text('rounds.overdue'));
});

function keep(): void {
  keepOwnPlace();
  focusBoard();
}

// The keyboard goes on at the board instead of getting lost with the buttons.
onBeforeUnmount(() => {
  if (buttons.value?.contains(document.activeElement) === true) focusBoard();
});
</script>

<template>
  <StripBar :label="text('workshop.label')" data-area="strip">
    <!-- Screen readers hear every phase once, not every second. -->
    <p aria-live="off" :class="isOverdue ? 'text-body' : 'text-title'">
      <template v-if="words"
        >{{ words.before }}<span class="text-display tabular-nums">{{ words.count }}</span
        >{{ words.after }}</template
      >
      <template v-else>{{ text(isOverdue ? 'rounds.overdue' : 'rounds.revealing') }}</template>
    </p>
    <div ref="buttons" class="flex flex-wrap items-center justify-center gap-1 empty:hidden">
      <StripButton v-if="hasOffered" :class="{ invisible: offer === null }" @click="keep">
        {{ text(offer === 'back' ? 'follow.back' : 'follow.stay') }}
      </StripButton>
      <StripButton
        v-if="mayControl && moment.phase === 'countdown'"
        :disabled="isBusy"
        @click="emit('continue')"
      >
        {{ text('rounds.goOn') }}
      </StripButton>
    </div>
  </StripBar>
</template>
