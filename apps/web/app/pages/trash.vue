<script setup lang="ts">
import type { TrashedBoard } from '@zukumi/model';
import BackToOverview from '~/look/BackToOverview.vue';
import MascotLook from '~/look/MascotLook.vue';
import PageHeader from '~/look/PageHeader.vue';
import { showNotice } from '~/notice/notices';
import TrashedEntry from '~/trash/TrashedEntry.vue';
import { useTrash } from '~/trash/use-trash';

definePageMeta({ areas: ['boards'] });

const text = useText();
const problemText = useProblemText();
const { list, load, restore, erase } = useTrash();
const isBusy = shallowRef(false);
const title = useTemplateRef<HTMLElement>('title');

/** The line changes or disappears, so the focus moves to the title. */
async function attempt(action: () => Promise<void>): Promise<boolean> {
  if (isBusy.value) return false;
  isBusy.value = true;
  try {
    await action();
    title.value?.focus();
    return true;
  } catch (error) {
    showNotice({ text: problemText(error) });
    return false;
  } finally {
    isBusy.value = false;
  }
}

async function bringBack(board: TrashedBoard): Promise<void> {
  if (await attempt(() => restore(board))) {
    showNotice({ text: text('boards.trash.restored', { board: board.name }) });
  }
}

useHead({ title: () => text('boards.trash.title') });
void load();
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PageHeader />
    <main class="mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <div class="mx-auto flex max-w-[860px] flex-col items-start gap-6">
        <BackToOverview />
        <h1 ref="title" tabindex="-1" class="text-display">{{ text('boards.trash.title') }}</h1>
        <p class="max-w-[70ch] text-ink-soft">{{ text('boards.trash.hint') }}</p>

        <MascotLook v-if="list.state === 'ready' && list.boards.length === 0" />
        <p v-if="list.state === 'loading'" role="status" class="late">
          {{ text('boards.trash.loading') }}
        </p>
        <div
          v-else-if="list.state === 'failed'"
          role="alert"
          class="flex flex-col items-start gap-3"
        >
          <h2 class="text-label">{{ text('boards.trash.failed') }}</h2>
          <p>{{ problemText(list.error) }}</p>
          <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
        </div>
        <p v-else-if="list.boards.length === 0" role="status">{{ text('boards.trash.empty') }}</p>
        <ul v-else :aria-label="text('boards.trash.list')" class="w-full divide-y divide-line">
          <TrashedEntry
            v-for="board in list.boards"
            :key="board.id"
            :board="board"
            :is-busy="isBusy"
            @restore="bringBack(board)"
            @erase="attempt(() => erase(board))"
          />
        </ul>
      </div>
    </main>
  </div>
</template>
