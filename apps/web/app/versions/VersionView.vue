<script setup lang="ts">
import type { Aside, DocumentView, Id, Seq } from '@zukumi/model';
import type { BoardDetails, BoardVersion, RestoredVersion } from '@zukumi/model/service';
import LoadProblem from '~/look/LoadProblem.vue';
import { useReturnFocus } from '~/look/return-focus';
import StripButton from '~/look/StripButton.vue';
import { showNotice } from '~/notice/notices';
import BoardStill from './BoardStill.vue';
import * as routes from './routes';
import { useHistoryAttempt } from './use-history-attempt';
import { useMoment } from './use-moment';
import { useVersionContents } from './use-version-contents';
import { useVersionCopy } from './use-version-copy';
import { wayBack } from './way-back';

/** One earlier state, over the board of today. */
const { board, version, mayCopy, viewNow } = defineProps<{
  board: BoardDetails;
  version: BoardVersion;
  /** Whether a new board may come from it. */
  mayCopy: boolean;
  /** The board as it is now. */
  viewNow: () => DocumentView | null;
}>();
const emit = defineEmits<{
  /** It has the focus, so what lies behind it no longer needs it. */
  shown: [];
  close: [];
  restored: [step: Aside | null];
}>();

const text = useText();
const problemText = useProblemText();
const momentOf = useMoment();
const { isBusy, attempt } = useHistoryAttempt();
const { isCopying, copy } = useVersionCopy({
  board,
  version,
  open: (id) => navigateTo(`/boards/${id}`),
});
const view = useTemplateRef<HTMLElement>('view');
useReturnFocus(view);
onMounted(() => {
  emit('shown');
});

const { contents, problem, load } = useVersionContents(
  () => routes.loadVersion(board.id, version.id),
  () => viewNow(),
);

async function restore(): Promise<void> {
  const done = await restored(version.id);
  if (done === null) return;
  const { before, seq, lacksPictures } = done;
  if (before === null) {
    emit('restored', null);
    showNotice({ text: text(lacksPictures ? 'history.withoutPictures' : 'history.same') });
    return;
  }
  const step = seq === undefined ? null : wayBack({ before, restored: version.id, seq }, bringBack);
  emit('restored', step);
  showNotice({
    text: text(lacksPictures ? 'history.withoutPictures' : 'history.restored'),
    ...(step !== null && { action: { label: text('common.undo'), run: step.undo } }),
  });
}

/** `null` if it did not work, which the person knows by then. */
async function restored(id: Id): Promise<RestoredVersion | null> {
  const answers: RestoredVersion[] = [];
  await attempt(
    async () => {
      answers.push(await routes.restoreVersion(board.id, id));
    },
    { forbidden: text('history.refused') },
  );
  return answers[0] ?? null;
}

async function bringBack(id: Id, ifUnchangedSince: Seq): Promise<Seq | null> {
  const answers: RestoredVersion[] = [];
  await attempt(async () => {
    answers.push(await routes.restoreVersion(board.id, id, ifUnchangedSince));
  });
  return answers[0]?.seq ?? null;
}
</script>

<template>
  <section
    ref="view"
    role="dialog"
    tabindex="-1"
    :aria-label="text('history.viewing', { date: momentOf(version.at) })"
    class="absolute inset-0 z-30 flex flex-col bg-canvas outline-none"
    @keydown.esc.stop="emit('close')"
  >
    <header
      class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 bg-notice px-4 py-2 text-on-notice"
    >
      <div class="min-w-0 flex-1 basis-60">
        <p class="text-label break-words">
          {{ version.name ?? text(`history.kind.${version.kind}`) }}, {{ momentOf(version.at) }}
        </p>
        <p class="text-small">{{ text('history.hint') }}</p>
        <p v-if="contents?.unreadable" role="status" class="text-small">
          {{ text('saving.unreadable', { count: contents.unreadable.length }) }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-1">
        <StripButton :disabled="isBusy || !contents" @click="restore">
          {{ text('history.restore') }}
        </StripButton>
        <StripButton v-if="mayCopy" :disabled="isBusy || isCopying || !contents" @click="copy">
          {{ text('history.copy') }}
        </StripButton>
        <StripButton @click="emit('close')">
          {{ text('history.back') }}
        </StripButton>
      </div>
    </header>
    <BoardStill
      v-if="contents"
      :board="board.id"
      :objects="contents.objects"
      :language="board.language"
      class="min-h-0 flex-1"
      @failed="problem = $event"
    />
    <div v-if="problem" class="m-auto p-6">
      <LoadProblem :reason="problemText(problem)" @retry="load" />
    </div>
    <p v-else-if="!contents" role="status" class="late m-auto text-ink-soft">
      {{ text('history.opening') }}
    </p>
  </section>
</template>

<style scoped>
header :focus-visible {
  outline-color: var(--zk-color-notice-focus);
}
</style>
