<script setup lang="ts">
import type { AuthorDisplay, Id } from '@zukumi/model';
import { shortText } from '~/announce/describe-change';
import { loadBoardPeople } from '~/api/routes';
import { useAuthors } from '~/authors/use-authors';
import { bodyText } from '~/comments/threads';
import SidePanel from '~/look/SidePanel.vue';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { useAttempt } from '~/workshop/use-attempt';
import { authorshipOf } from './authorship';
import type { OpenReport, Reports } from './use-reports';

/** Reported objects and comments, for whoever may moderate. */
const { board, reports, display, nameOf, mayRemove } = defineProps<{
  board: Id;
  reports: Reports;
  /** Whether the board shows who has written something. */
  display: AuthorDisplay;
  /** Of somebody who has written a comment. */
  nameOf: (person: Id) => string;
  mayRemove: (report: OpenReport) => boolean;
}>();
const emit = defineEmits<{
  close: [];
  show: [report: OpenReport];
  remove: [report: OpenReport];
  /** The person wants to hide the object from others, or to show it again. */
  hide: [object: Id];
}>();

const text = useText();
const problemText = useProblemText();
const { isBusy, attempt } = useAttempt();
const content = useTemplateRef<HTMLElement>('content');

const open = computed(() => reports.open.value ?? []);
const objects = computed(() =>
  open.value.flatMap((report) => (report.type === 'object' ? [report.object] : [])),
);
const { notice, authorOf } = useAuthors({
  display: () => display,
  shared: (id) => objects.value.find((object) => object.id === id),
  load: async () => (await loadBoardPeople(board)).people,
  nameOf: usePersonName(),
  imported: () => text('people.imported'),
  failed: (error) => {
    showNotice({ text: problemText(error) });
  },
});
watch(
  objects,
  (shown) => {
    notice(shown.map(({ id }) => id));
  },
  { immediate: true },
);

function wordsOf(report: OpenReport): string {
  return report.type === 'object'
    ? shortText(report.object) || text(`kind.${report.object.kind}`)
    : bodyText(report.comment.body, nameOf);
}

function originOf(report: OpenReport): string | null {
  if (report.type === 'comment') {
    return text('reports.commentBy', { name: nameOf(report.comment.author) });
  }
  const author = authorshipOf(report.object, authorOf);
  if (author.type === 'named') return text('reports.writtenBy', { name: author.name });
  return author.type === 'nobody' ? text('reports.writtenByNobody') : null;
}

const entries = computed(() =>
  open.value.map((report) => ({ report, name: wordsOf(report), origin: originOf(report) })),
);

/** The button that was pressed goes away together with its entry. */
watch(
  () => entries.value.length,
  async () => {
    if (content.value?.contains(document.activeElement) !== true) return;
    await nextTick();
    if (content.value.contains(document.activeElement)) return;
    (content.value.querySelector('button') ?? content.value).focus();
  },
);
</script>

<template>
  <SidePanel :title="text('reports.title')" @close="emit('close')">
    <template #top>
      <p class="px-4 pb-3 text-small text-ink-soft">{{ text('reports.hint') }}</p>
    </template>
    <div ref="content" tabindex="-1" class="outline-none">
      <div
        v-if="reports.problem.value"
        role="alert"
        class="flex flex-col items-start gap-3 px-2 py-4"
      >
        <p>{{ problemText(reports.problem.value) }}</p>
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.retry')"
          @click="reports.load"
        />
      </div>
      <p v-else-if="reports.open.value === null" role="status" class="late px-2 py-4">
        {{ text('reports.loading') }}
      </p>
      <p v-else-if="entries.length === 0" role="status" class="px-2 py-4 text-ink-soft">
        {{ text('reports.none') }}
      </p>
      <ul v-if="entries.length > 0" class="flex flex-col gap-4">
        <li v-for="{ report, name, origin } in entries" :key="report.id">
          <button
            type="button"
            class="flex min-h-11 w-full flex-col justify-center gap-0.5 rounded-md p-2 text-start hover:bg-hover"
            :title="text('reports.show')"
            @click="emit('show', report)"
          >
            <span class="line-clamp-3 break-words">{{ name }}</span>
            <span v-if="origin" class="text-small">{{ origin }}</span>
          </button>
          <div class="flex flex-wrap gap-2 px-2 pt-1">
            <UButton
              color="neutral"
              variant="outline"
              :label="text('reports.resolve')"
              :aria-label="text('reports.resolveNamed', { name })"
              :disabled="isBusy"
              @click="attempt(() => reports.resolve(report.id))"
            />
            <UButton
              v-if="report.type === 'object'"
              color="neutral"
              variant="ghost"
              :label="text(report.isHidden ? 'reports.showAgain' : 'reports.hide')"
              :aria-label="
                text(report.isHidden ? 'reports.showAgainNamed' : 'reports.hideNamed', { name })
              "
              @click="emit('hide', report.object.id)"
            />
            <UButton
              v-if="mayRemove(report)"
              color="neutral"
              variant="ghost"
              :label="text('reports.remove')"
              :aria-label="text('reports.removeNamed', { name })"
              @click="emit('remove', report)"
            />
          </div>
        </li>
      </ul>
    </div>
  </SidePanel>
</template>
