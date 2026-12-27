<script setup lang="ts">
import type { BoardObject, Id, SearchQuery } from '@zukumi/model';
import type { Desk } from '~/board/desk';
import { useAskAgain } from '~/loading/use-ask-again';
import { showNotice } from '~/notice/notices';
import { isFixed } from '~/selection/fixed';
import { saveVersion } from '~/versions/routes';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import SearchPanel from './SearchPanel.vue';
import { useBoardSearch } from './use-board-search';
import { useReplacing } from './use-replacing';

/** Searches the open board as long as it is shown. */
const { board, desk, revision, last, mayReplace, mayProtect, describe } = defineProps<{
  board: Id;
  desk: Desk;
  /** Changes with the document. */
  revision: number;
  /** What was asked last time. */
  last: SearchQuery | null;
  mayReplace: boolean;
  mayProtect: boolean;
  describe: (object: BoardObject) => string;
}>();
const emit = defineEmits<{ close: []; ask: [query: SearchQuery]; offerUndo: [message: string] }>();

const text = useText();
const problemText = useWorkshopProblemText();
const panel = useTemplateRef<InstanceType<typeof SearchPanel>>('panel');

const search = useBoardSearch({
  board: () => desk,
  revision: () => revision,
  askAgain: useAskAgain(),
  last,
});
const replacing = useReplacing({
  session: () => desk.session,
  search,
  mayChange: (object) => mayReplace && !isFixed(object, mayProtect),
  secure: async () => {
    await saveVersion(board, null);
  },
  done: ({ replaced, left }) => {
    const message =
      left === 0
        ? text('boardSearch.replaced', { count: replaced })
        : text('boardSearch.partly', { count: replaced, left });
    if (replaced > 0) emit('offerUndo', message);
    else showNotice({ text: message });
  },
});
const found = computed(() => {
  const hit = search.hits.value[search.current.value];
  const object = hit === undefined ? undefined : desk.session?.view.get(hit.object);
  return object === undefined ? '' : describe(object);
});

function run(change: () => Promise<void>): void {
  change().catch((error: unknown) => {
    showNotice({
      text: text('boardSearch.notReplaced', { reason: problemText(error) }),
      action: {
        label: text('common.retry'),
        run: () => {
          run(change);
        },
      },
    });
  });
}

search.open();
watch(search.query, (query) => {
  emit('ask', query);
});
watch(search.isOpen, () => {
  emit('close');
});
onBeforeUnmount(search.end);
defineExpose({ close: search.close, focus: () => panel.value?.focus() });
</script>

<template>
  <SearchPanel
    ref="panel"
    :query="search.query.value"
    :hits="search.hits.value"
    :current="search.current.value"
    :choices="search.choices.value"
    :found="found"
    :replaceable="mayReplace ? replacing.open.value : null"
    @replace="run(() => replacing.replace($event))"
    @replace-all="run(() => replacing.replaceAll($event))"
    @change="search.change"
    @step="search.step"
    @select-all="search.selectAll"
    @close="search.close"
  />
</template>
