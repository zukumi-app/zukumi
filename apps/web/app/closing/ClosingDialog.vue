<script setup lang="ts">
import type { Figure } from '@zukumi/engine';
import type { DocumentView, Id } from '@zukumi/model';
import type { BoardDetails, PeopleOnBoard, VoteInfo } from '@zukumi/model/service';
import type { Arrange } from '~/board-file/bring-in';
import { usualPart, targetsOf, type Contents, type Format, type Look } from '~/exporting/choices';
import { useBoardExport } from '~/exporting/use-board-export';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { saveVersion } from '~/versions/routes';
import { useHistoryAttempt } from '~/versions/use-history-attempt';
import { isEmptySheet } from './result-sheet';
import { copySheet } from './sheet-copy';
import { sheetArrangement } from './sheet-objects';
import SheetPreview from './SheetPreview.vue';
import { wordsOf } from './sheet-words';
import { summaryOf } from './summary';
import { useResultSheet } from './use-result-sheet';

/** Shows what a workshop has led to, lets people keep it, and ends the workshop. */
const {
  board,
  view,
  votes,
  vote,
  isHidden,
  notePaper,
  mayExport,
  mayEdit,
  mayName,
  viewNow,
  hasHistory,
  nameOf,
  figureOf,
  loadPeople,
  loadPicture,
  insert,
  finish,
} = defineProps<{
  board: BoardDetails;
  view: DocumentView;
  /** Result of the last vote. */
  votes: ReadonlyMap<Id, number>;
  /** The last one, open or closed. */
  vote: VoteInfo | null;
  /** Whether only the person sees the object. */
  isHidden: (object: Id) => boolean;
  notePaper: Look['notePaper'];
  /** Asked also after the dialog has closed, as a file may take longer. */
  mayExport: () => boolean;
  mayEdit: boolean;
  /**
   * Whether people may learn who takes care of something. Asked also after the dialog has closed, as a
   * file may take longer.
   */
  mayName: () => boolean;
  /** The board as it is now, for as long. Null once the person has left it. */
  viewNow: () => DocumentView | null;
  /** Whether the server can keep the board as it is now under a name. */
  hasHistory: boolean;
  nameOf: (account: Id) => string | null;
  figureOf: (account: Id) => Figure | null;
  /** Nobody while nobody may be named. */
  loadPeople: () => Promise<PeopleOnBoard>;
  loadPicture: (media: Id) => Promise<ImageBitmap>;
  /** Puts objects on free space and shows them. */
  insert: (coming: Promise<Arrange>) => Promise<void>;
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
  view: () => viewNow() ?? view,
  votes,
  mayName,
  mayExport,
  nameOf,
  figureOf,
  loadPeople,
  loadPicture,
});

const { sheet, onBoard } = useResultSheet({
  source: () => ({ view, vote, isHidden }),
  mayName,
  loadPeople: () => loadPeople(),
  onMissing: (error) => {
    showNotice({ text: problemText(error) });
  },
});
const today = new Date();

const words = computed(() => {
  const people = (onBoard.value?.people ?? []).map((person) => {
    const { id, color, picture = null } = person;
    return [id, { name: personName(person), color, picture }] as const;
  });
  const day = (date: Date, timeZone?: 'UTC'): string =>
    new Intl.DateTimeFormat(region.value, {
      dateStyle: 'medium',
      ...(timeZone !== undefined && { timeZone }),
    }).format(date);
  return wordsOf(sheet.value, { text, day }, { board: board.name, today, people: new Map(people) });
});

const placing = shallowRef<'ready' | 'working' | 'done'>('ready');

async function place(): Promise<void> {
  const { value: loaded } = onBoard;
  if (loaded === null || placing.value !== 'ready') return;
  placing.value = 'working';
  // On a board without assigning, nobody can be put in charge any more.
  const assignable = new Set(board.allowsAssigning ? loaded.assignable : []);
  const sheetOnBoard = sheetArrangement(words.value, (person) => assignable.has(person));
  try {
    await insert(Promise.resolve(sheetOnBoard));
    placing.value = 'done';
  } catch (error) {
    placing.value = 'ready';
    showNotice({ text: problemText(error) });
  }
}

async function copy(): Promise<void> {
  if (onBoard.value === null) return;
  const isCopied = await copySheet(words.value);
  showNotice({ text: text(isCopied ? 'closing.copied' : 'closing.notCopied') });
}

const files: readonly Format[] = ['pdf', 'png', 'csv'];

/** The usual choices. Whoever wants others takes the dialog for exports. */
async function keep(format: Format): Promise<void> {
  if (source.value === null) return;
  const frames = summaryOf(view, votes).frames.map(({ id }) => id);
  const contents: Contents = { selection: [], frames };
  const look: Look = { scale: 2, scheme: 'light', background: true, notePaper };
  const part = usualPart(format, contents, 'board', null);
  const targets = targetsOf({ part, frames, area: null }, contents);
  await save(format, targets, look);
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
        <p v-if="isEmptySheet(sheet)">{{ text('closing.empty') }}</p>
        <div v-else class="flex flex-col gap-3">
          <SheetPreview :words="words" />
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="mayEdit"
              :label="text('closing.sheet.place')"
              :aria-disabled="onBoard === null || placing !== 'ready'"
              @click="place"
            />
            <UButton
              color="neutral"
              variant="outline"
              :label="text('closing.copy')"
              :aria-disabled="onBoard === null"
              @click="copy"
            />
          </div>
          <p role="status" class="text-ink-soft empty:sr-only">
            {{ placing === 'done' ? text('closing.sheet.placed') : '' }}
          </p>
        </div>

        <section v-if="mayExport()" class="flex flex-col gap-3 border-t border-line pt-6">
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
