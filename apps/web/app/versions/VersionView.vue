<script setup lang="ts">
import type { BoardDetails, BoardVersion, Id, VersionContents } from '@zukumi/model';
import { useReturnFocus } from '~/look/return-focus';
import { showNotice } from '~/notice/notices';
import BoardStill from './BoardStill.vue';
import * as routes from './routes';
import { useHistoryAttempt } from './use-history-attempt';
import { useMoment } from './use-moment';
import { useVersionCopy } from './use-version-copy';

/** One earlier state, over the board of today. */
const { board, version, mayCopy } = defineProps<{
  board: BoardDetails;
  version: BoardVersion;
  /** Whether a new board may come from it. */
  mayCopy: boolean;
}>();
const emit = defineEmits<{ close: []; restored: [] }>();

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

const contents = shallowRef<VersionContents | null>(null);
const problem = shallowRef<unknown>(null);

async function load(): Promise<void> {
  problem.value = null;
  try {
    contents.value = await routes.loadVersion(board.id, version.id);
  } catch (error) {
    problem.value = error;
  }
}

async function restore(): Promise<void> {
  let before: Id | null = null;
  const isDone = await attempt(
    async () => {
      before = await routes.restoreVersion(board.id, version.id);
    },
    { forbidden: text('history.refused') },
  );
  if (!isDone) return;
  emit('restored');
  offerWayBack(before);
}

function offerWayBack(before: Id | null): void {
  if (before === null) {
    showNotice({ text: text('history.same') });
    return;
  }
  showNotice({
    text: text('history.restored'),
    action: {
      label: text('common.undo'),
      run: () => void attempt(async () => void (await routes.restoreVersion(board.id, before))),
    },
  });
}

void load();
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
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="action"
          :disabled="isBusy || isCopying || !contents"
          @click="restore"
        >
          {{ text('history.restore') }}
        </button>
        <button
          v-if="mayCopy"
          type="button"
          class="action"
          :disabled="isBusy || isCopying || !contents"
          @click="copy"
        >
          {{ text('history.copy') }}
        </button>
        <button type="button" class="action" @click="emit('close')">
          {{ text('history.back') }}
        </button>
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
    <div v-if="problem" role="alert" class="m-auto flex flex-col items-center gap-3 p-6">
      <p>{{ problemText(problem) }}</p>
      <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
    </div>
    <p v-else-if="!contents" role="status" class="late m-auto">{{ text('history.opening') }}</p>
  </section>
</template>

<style scoped>
.action {
  min-block-size: 40px;
  border-radius: var(--sr-rounded-sm);
  padding-inline: var(--sr-spacing-3);
  text-decoration: underline;
  text-underline-offset: 4px;
}

.action:disabled {
  text-decoration: none;
}

header :focus-visible {
  outline-color: var(--sr-color-notice-focus);
}

@media (pointer: coarse) {
  .action {
    min-block-size: 44px;
  }
}
</style>
