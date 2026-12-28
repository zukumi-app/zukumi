<script setup lang="ts">
import { limits, type Id } from '@zukumi/model';
import { failureCode } from '~/api/request';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import SidePanel from '~/look/SidePanel.vue';
import { showNotice } from '~/notice/notices';
import { loadNote, saveNote, usePresenterNote } from './presenter-notes';
import { slideAfter, type Slide } from './slides';

/** Own notes for every slide, to prepare and to read while presenting. */
const { board, slides, shown } = defineProps<{
  board: Id;
  slides: readonly Slide[];
  /** The slide everybody is at, `null` while nobody presents. */
  shown: Id | null;
}>();
const emit = defineEmits<{ close: []; turn: [step: 1 | -1] }>();
const text = useText();
const problemText = useProblemText();

const chosen = shallowRef<Id | null>(null);
const index = computed(() => {
  const place = slides.findIndex(({ id }) => id === (shown ?? chosen.value));
  return place === -1 ? 0 : place;
});
const slide = computed(() => slides[index.value] ?? null);
const following = computed(() => slides[index.value + 1] ?? null);

const {
  text: written,
  write,
  saveNow,
} = usePresenterNote(
  computed(() => slide.value?.id ?? null),
  {
    load: (frame) => loadNote(board, frame),
    save: (frame, note) => saveNote(board, frame, note),
    failed: (error) => {
      // A new frame may not be saved yet. The next attempt comes by itself.
      if (failureCode(error) !== 'not_found') showNotice({ text: problemText(error) });
    },
  },
);

function turn(step: 1 | -1): void {
  if (shown !== null) emit('turn', step);
  else {
    const next = slideAfter(slides, slide.value?.id ?? null, step, index.value);
    if (next !== undefined) chosen.value = next.id;
  }
}
</script>

<template>
  <SidePanel :title="text('presentation.notes.title')" @close="emit('close')">
    <p v-if="slide === null" class="px-2 pb-2">{{ text('presentation.noFrames') }}</p>
    <div v-else class="flex flex-col gap-3 px-2 pb-2">
      <div class="flex items-center gap-1">
        <BarButton
          :label="text('presentation.previous')"
          :aria-disabled="index === 0"
          @click="turn(-1)"
        >
          <AppIcon name="chevron" class="rotate-90" />
        </BarButton>
        <p role="status" class="min-w-0 flex-1 text-center break-words">
          {{
            text('presentation.titled', {
              number: index + 1,
              count: slides.length,
              title: slide.name,
            })
          }}
        </p>
        <BarButton
          :label="text('presentation.next')"
          :aria-disabled="following === null"
          @click="turn(1)"
        >
          <AppIcon name="chevron" class="-rotate-90" />
        </BarButton>
      </div>
      <UFormField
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
        :href="`/boards/${board}?notes`"
        target="_blank"
        rel="noopener noreferrer"
        class="self-start text-small underline underline-offset-4"
      >
        {{ text('presentation.notes.window') }}
      </a>
    </div>
  </SidePanel>
</template>
