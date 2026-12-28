<script setup lang="ts">
import type { TrashedBoard } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import { useChoices } from '~/api/use-choices';
import BackToOverview from '~/look/BackToOverview.vue';
import { rememberPlace } from '~/look/keep-place';
import AppMascot from '~/look/AppMascot.vue';
import { showNotice } from '~/notice/notices';
import PlaceLayout from '~/teams/PlaceLayout.vue';
import TrashedEntry from '~/trash/TrashedEntry.vue';
import { useTrash } from '~/trash/use-trash';

defineOptions({ name: 'TrashPage' });

definePageMeta({ areas: ['boards'] });

const text = useText();
const problemText = useProblemText();
const { list, load, restore, erase } = useTrash();
const changes = useChoices(
  (_board, change: () => Promise<void>) => change(),
  (error) => {
    showNotice({ text: problemText(error) });
  },
);
const title = useTemplateRef<HTMLElement>('title');

async function attempt({ id }: TrashedBoard, change: () => Promise<void>): Promise<boolean> {
  if (changes.waiting(id) !== undefined) return false;
  const goOn = rememberPlace(document.activeElement);
  if (!(await changes.choose(id, change))) return false;
  await nextTick();
  // The line may have taken the focus along. In another line it stays.
  if (document.activeElement === document.body && !goOn()) {
    title.value?.focus({ preventScroll: true });
  }
  return true;
}

async function bringBack(board: TrashedBoard): Promise<void> {
  if (await attempt(board, () => restore(board))) {
    showNotice({ text: text('boards.trash.restored', { board: board.name }) });
  }
}

useHead({ title: () => text('boards.trash.title') });
void load();
</script>

<template>
  <PlaceLayout :name="text('boards.trash.title')">
    <div class="flex w-full max-w-[860px] flex-col items-start gap-6">
      <BackToOverview />
      <div class="flex flex-wrap items-center gap-4">
        <AppMascot v-if="list.state !== 'failed'" pose="trash" class="size-21" />
        <h1 ref="title" tabindex="-1" class="text-display">{{ text('boards.trash.title') }}</h1>
      </div>
      <p class="max-w-[70ch] text-ink-soft">{{ text('boards.trash.hint') }}</p>

      <p v-if="list.state === 'loading'" role="status" class="late text-ink-soft">
        {{ text('boards.trash.loading') }}
      </p>
      <div v-else-if="list.state === 'failed'" role="alert" class="flex flex-col items-start gap-3">
        <AppMascot v-if="failureCode(list.error) === 'offline'" pose="offline" class="size-25" />
        <h2 class="text-label">{{ text('boards.trash.failed') }}</h2>
        <p>{{ problemText(list.error) }}</p>
        <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
      </div>
      <p v-else-if="list.boards.length === 0" role="status" class="text-ink-soft">
        {{ text('boards.trash.empty') }}
      </p>
      <ul v-else :aria-label="text('boards.trash.list')" class="w-full divide-y divide-line">
        <TrashedEntry
          v-for="board in list.boards"
          :key="board.id"
          :board="board"
          :is-busy="changes.waiting(board.id) !== undefined"
          @restore="bringBack(board)"
          @erase="attempt(board, () => erase(board))"
        />
      </ul>
    </div>
  </PlaceLayout>
</template>
