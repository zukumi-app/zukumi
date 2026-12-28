<script setup lang="ts">
import type { DocumentView, Id } from '@zukumi/model';
import type { BoardDetails, PeopleOnBoard } from '@zukumi/model/service';
import { usualPart, targetsOf, type Contents, type Format, type Look } from '~/exporting/choices';
import { useBoardExport } from '~/exporting/use-board-export';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { copyWhenReady } from '~/sharing/clipboard';
import { saveVersion } from '~/versions/routes';
import { useHistoryAttempt } from '~/versions/use-history-attempt';
import { summaryOf } from './summary';

/** Shows what a workshop has led to, lets people keep it, and ends the workshop. */
const {
  board,
  view,
  votes,
  notePaper,
  mayExport,
  hasHistory,
  nameOf,
  loadPeople,
  loadPicture,
  finish,
} = defineProps<{
  board: BoardDetails;
  view: DocumentView;
  /** Result of the last vote. */
  votes: ReadonlyMap<Id, number>;
  notePaper: Look['notePaper'];
  mayExport: boolean;
  /** Whether the server can keep the board as it is now under a name. */
  hasHistory: boolean;
  nameOf: (account: Id) => string | null;
  /** Nobody while nobody may be named. */
  loadPeople: () => Promise<PeopleOnBoard>;
  loadPicture: (media: Id) => Promise<ImageBitmap>;
  /** Answers whether the workshop has ended. */
  finish: () => Promise<boolean>;
}>();
const emit = defineEmits<{ close: [] }>();

const text = useText();
const problemText = useProblemText();
const personName = usePersonName();
const region = useFormats();
const { source, hasFailed, working, save } = useBoardExport({
  board,
  view,
  votes,
  nameOf,
  loadPeople,
  loadPicture,
});

const summary = summaryOf(view, votes);
const isEmpty = summary.frames.length + summary.ranking.length + summary.cards.length === 0;
/** Null until they are known. Without them only the names are missing. */
const names = shallowRef<ReadonlyMap<Id, string> | null>(null);
if (summary.cards.some(({ assignee }) => assignee !== null)) {
  loadPeople()
    .then(({ people }) => {
      names.value = new Map(people.map((person) => [person.id, personName(person)]));
    })
    .catch((error: unknown) => {
      showNotice({ text: problemText(error) });
    });
}

const frameLines = computed(() =>
  summary.frames.map(({ id, title, texts }, index) => ({
    id,
    line: text('closing.frame', {
      title: title === '' ? text('exporting.untitled', { number: index + 1 }) : title,
      count: texts,
    }),
  })),
);
const rankingLines = computed(() =>
  summary.ranking.map(({ id, place, name, votes: count }) => ({
    id,
    line: text('closing.ranked', {
      place,
      name: name === '' ? text('board.describe.empty') : name,
      count,
    }),
  })),
);
const cardLines = computed(() => {
  const day = new Intl.DateTimeFormat(region.value, { dateStyle: 'medium', timeZone: 'UTC' });
  return summary.cards.map(({ id, title, assignee, due, done }) => {
    const values = {
      title: title === '' ? text('board.describe.empty') : title,
      person: assignee === null ? '' : (names.value?.get(assignee) ?? ''),
      due: due === null ? '' : day.format(new Date(due)),
    };
    // Somebody whose name is not known here is still somebody.
    const taken = values.person === '' ? 'taken' : 'assigned';
    const who = assignee === null ? 'open' : taken;
    const key = due === null ? who : (`${who}Due` as const);
    const line = text(`closing.card.${key}`, values);
    return { id, line: done ? text('closing.card.done', { card: line }) : line };
  });
});
const titles = {
  frames: 'closing.frames',
  ranking: 'vote.ranking',
  cards: 'closing.cards',
} as const;
const sections = computed(() =>
  [
    { name: 'frames' as const, lines: frameLines.value },
    { name: 'ranking' as const, lines: rankingLines.value },
    { name: 'cards' as const, lines: cardLines.value },
  ].filter(({ lines }) => lines.length > 0),
);
const titleOf = (name: keyof typeof titles) => text(titles[name]);

async function copy(): Promise<void> {
  const parts = sections.value.map(({ name, lines }) =>
    [titleOf(name), ...lines.map(({ line }) => line)].join('\n'),
  );
  const isCopied = await copyWhenReady(Promise.resolve([board.name, ...parts].join('\n\n')));
  showNotice({ text: text(isCopied ? 'closing.copied' : 'closing.notCopied') });
}

const files: readonly Format[] = ['pdf', 'png', 'csv'];

/** The usual choices. Whoever wants others takes the dialog for exports. */
async function keep(format: Format): Promise<void> {
  const { value: opened } = source;
  if (opened === null) return;
  const frames = summary.frames.map(({ id }) => id);
  const contents: Contents = { selection: [], frames };
  const look: Look = { scale: 2, scheme: 'light', background: true, notePaper };
  const part = usualPart(format, contents, 'board', null);
  const targets = targetsOf({ part, frames, area: null }, contents);
  await save(format, () => opened.draw(targets), look);
}

const isFinishing = shallowRef(false);
const { attempt } = useHistoryAttempt();

/** Answers whether the result is safe. */
function keepVersion(): Promise<boolean> {
  return attempt(async () => {
    await saveVersion(board.id, text('closing.version'));
  });
}

async function end(): Promise<void> {
  if (isFinishing.value) return;
  isFinishing.value = true;
  try {
    if (hasHistory && !(await keepVersion())) return;
    if (await finish()) emit('close');
  } finally {
    isFinishing.value = false;
  }
}
</script>

<template>
  <UModal open :title="text('workshop.finish')" @update:open="emit('close')">
    <template #body>
      <div class="flex flex-col gap-6">
        <p v-if="isEmpty">{{ text('closing.empty') }}</p>
        <section v-for="{ name, lines } in sections" :key="name" class="flex flex-col gap-2">
          <h3 class="text-label">{{ titleOf(name) }}</h3>
          <ul class="flex flex-col gap-1">
            <li v-for="{ id, line } in lines" :key="id" class="break-words">{{ line }}</li>
          </ul>
        </section>
        <div v-if="!isEmpty">
          <UButton
            color="neutral"
            variant="ghost"
            class="-ms-2.5"
            :label="text('closing.copy')"
            @click="copy"
          />
        </div>

        <section v-if="mayExport" class="flex flex-col gap-3 border-t border-line pt-6">
          <h3 class="text-label">{{ text('closing.keep') }}</h3>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-for="format in files"
              :key="format"
              color="neutral"
              variant="outline"
              :label="text(`exporting.formats.${format}`)"
              :aria-disabled="source === null || working !== null"
              @click="keep(format)"
            />
          </div>
          <p role="status" class="text-ink-soft empty:sr-only">
            {{ working === null ? '' : text('exporting.working') }}
          </p>
          <p v-if="board.authorDisplay !== 'never'" class="text-small text-ink-soft">
            {{ text('exporting.writers') }}
          </p>
          <p v-if="hasFailed" role="alert">{{ text('exporting.failed') }}</p>
        </section>

        <div class="flex flex-col items-start gap-3 border-t border-line pt-6">
          <p>{{ text('closing.about') }}</p>
          <UButton :label="text('workshop.finish')" :aria-disabled="isFinishing" @click="end" />
        </div>
      </div>
    </template>
  </UModal>
</template>
