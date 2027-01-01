<script setup lang="ts">
import { limits, type Id } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import SidePanel from '~/look/SidePanel.vue';
import { showNotice } from '~/notice/notices';
import { useChosenSlide } from './chosen-slide';
import { loadNote, saveNote, usePresenterNote } from './presenter-notes';
import type { Slide } from './slides';

/** Own notes for every slide, to prepare and to read while presenting. */
const { board, slides, shown, first } = defineProps<{
  board: Id;
  slides: readonly Slide[];
  /** The slide everybody is at, `null` while nobody presents. */
  shown: Id | null;
  /** The slide to begin with, `null` for the first one. */
  first: string | null;
}>();
const emit = defineEmits<{ close: []; turn: [step: 1 | -1] }>();
const text = useText();
const problemText = useProblemText();

const { slide, index, previous, following, choose } = useChosenSlide({
  slides: () => slides,
  shown: () => shown,
  first,
});

const {
  text: written,
  write,
  saveNow,
  leftOver,
} = usePresenterNote(
  board,
  computed(() => slide.value?.id ?? null),
  {
    load: (frame) => loadNote(board, frame),
    save: (frame, note) => saveNote(board, frame, note),
    failed: (error) => {
      showNotice({ text: problemText(error) });
    },
  },
);

function turn(step: 1 | -1): void {
  const next = step === 1 ? following.value : previous.value;
  if (shown !== null) emit('turn', step);
  else if (next !== undefined) choose(next);
}
</script>

<template>
  <SidePanel :title="text('presentation.notes.title')" @close="emit('close')">
    <p v-if="slides.length === 0" class="px-2 pb-2">{{ text('presentation.noFrames') }}</p>
    <div v-else class="flex flex-col gap-3 px-2 pb-2">
      <div class="flex items-center gap-1">
        <BarButton
          :label="text('presentation.previous')"
          :disabled="previous === undefined"
          @click="turn(-1)"
        >
          <AppIcon name="chevron" class="rotate-90" />
        </BarButton>
        <p role="status" class="min-w-0 flex-1 text-center break-words">
          {{
            slide === null
              ? text('presentation.gone')
              : text('presentation.titled', {
                  number: index + 1,
                  count: slides.length,
                  title: slide.name,
                })
          }}
        </p>
        <BarButton
          :label="text('presentation.next')"
          :disabled="following === undefined"
          @click="turn(1)"
        >
          <AppIcon name="chevron" class="-rotate-90" />
        </BarButton>
      </div>
      <UFormField
        v-if="slide !== null"
        :label="text('presentation.notes.label')"
        :help="text('presentation.notes.onlyYou')"
      >
        <UTextarea
          :model-value="written ?? ''"
          :rows="10"
          :maxlength="limits.presenterNoteCharacters"
          :readonly="written === null"
          class="w-full"
          @update:model-value="write(String($event))"
          @blur="saveNow"
        />
      </UFormField>
      <p v-if="following" class="text-small break-words">
        {{ text('presentation.notes.upNext', { title: following.name }) }}
      </p>
      <a
        :href="`/boards/${board}?notes=${slide?.id ?? ''}`"
        target="_blank"
        rel="noopener noreferrer"
        class="self-start text-small underline underline-offset-4"
      >
        {{ text('presentation.notes.window') }}
      </a>
    </div>
    <UFormField
      v-for="(note, place) in leftOver(slides)"
      :key="place"
      :label="text('presentation.gone')"
      class="px-2 pb-2"
    >
      <UTextarea :model-value="note" :rows="4" readonly class="w-full" />
    </UFormField>
  </SidePanel>
</template>
