<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';
import { objectKinds, type BoardObject, type Id } from '@zukumi/model';
import type { BoardDetails } from '@zukumi/model/service';
import { failureCode, requestFile } from '~/api/request';
import { saveFile } from '~/api/save-file';
import { picturePath } from '~/media/picture-source';
import { withPatience } from '~/media/patience';
import { uploadPicture } from '~/media/upload';
import {
  arrangementOf,
  openBoardFile,
  picturesIn,
  withStoredPictures,
  type Arrange,
  type FileContents,
  type OpenedFile,
} from './bring-in';
import { boardFileBlob, fileName, withoutLost } from './take-out';

/** Takes the whole board out as a file, or puts the objects of such a file on it. */
const {
  board,
  objects,
  unreadable,
  mayEdit,
  maySave,
  insert: insertOnBoard,
} = defineProps<{
  board: Pick<BoardDetails, 'id' | 'name' | 'language'>;
  objects: () => readonly BoardObject[];
  /** Objects of the board that are missing here. */
  unreadable: number;
  mayEdit: boolean;
  /** Asked once more when the file is ready. */
  maySave: () => boolean;
  /** Settles once the objects are on the board. Until then it counts as not saved. */
  insert: (arranging: Promise<Arrange>) => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();

const text = useText();
const problemText = useProblemText();

const opened = shallowRef<OpenedFile | null>(null);
const problem = shallowRef<string | null>(null);
const isBusy = shallowRef(false);
/** Pictures that are on the server already. */
const stored = shallowRef(0);
const stop = new AbortController();
onBeforeUnmount(() => {
  stop.abort();
});

const contents = computed(() => (opened.value?.ok === true ? opened.value : null));
const refusal = computed(() => (opened.value?.ok === false ? opened.value.reason : null));
const pictures = computed(() => (contents.value === null ? 0 : picturesIn(contents.value).length));
const leftOut = computed(() => [
  ...(contents.value?.unknown ?? []).map((entry) => ({ ...entry, reason: 'unknown' as const })),
  ...(contents.value?.damaged ?? []).map((entry) => ({ ...entry, reason: 'damaged' as const })),
]);

/** Kinds of a newer version have no name here but the one in the file. */
function nameOf(kind: string): string {
  const known = objectKinds.find((name) => name === kind);
  return known === undefined ? kind : text(`kind.${known}`);
}

async function attempt(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await action();
  } catch (error) {
    const isFull = failureCode(error) === 'quota_exceeded';
    problem.value = isFull ? text('boardFile.noRoom') : problemText(error);
  } finally {
    isBusy.value = false;
  }
}

function takeOut(): Promise<void> {
  return attempt(async () => {
    const load = (media: Id) => requestFile(picturePath(board.id, media), stop.signal);
    const file = await withoutLost(objects, (taken) =>
      boardFileBlob(board, taken, load, stop.signal),
    );
    if (!maySave()) return;
    if (file === 'too_large') problem.value = text('boardFile.tooLargeToSave');
    else if (file === 'too_many_objects') problem.value = text('boardFile.tooManyToSave');
    else saveFile(file, fileName(board.name));
  });
}

function choose({ target }: Event): void {
  if (!(target instanceof HTMLInputElement)) return;
  const file = target.files?.[0];
  if (file === undefined) return;
  void attempt(async () => {
    opened.value = await openBoardFile(file, stop.signal);
    // The same file can be chosen once more.
    target.value = '';
  });
}

function insert(): Promise<void> {
  return attempt(async () => {
    const { value } = contents;
    if (value === null) return;
    await insertOnBoard(arranged(value));
    emit('close');
  });
}

async function arranged(chosen: FileContents): Promise<Arrange> {
  stored.value = 0;
  const ready = await withStoredPictures(chosen, {
    newId: () => crypto.randomUUID(),
    store: async (media, picture) => {
      const options = { onProgress: () => undefined, signal: stop.signal };
      const send = () => uploadPicture(board.id, media, picture, options);
      await withPatience(send, stop.signal);
      stored.value += 1;
    },
  });
  // Whoever has closed the dialog meanwhile does not want them any more.
  stop.signal.throwIfAborted();
  return arrangementOf(ready);
}
</script>

<template>
  <DialogFrame :title="text('boardFile.title')" @close="emit('close')">
    <div class="flex flex-col gap-6">
      <section class="flex flex-col items-start gap-3">
        <h2 class="text-label">{{ text('boardFile.save') }}</h2>
        <p class="text-small text-ink-soft">{{ text('boardFile.saveHint') }}</p>
        <p v-if="unreadable > 0">{{ text('boardFile.unreadable', { count: unreadable }) }}</p>
        <UButton
          color="neutral"
          variant="outline"
          :label="text('boardFile.saveNow')"
          :disabled="isBusy"
          @click="takeOut"
        />
      </section>
      <section v-if="mayEdit" class="flex flex-col items-start gap-3 border-t border-line pt-6">
        <h2 class="text-label">{{ text('boardFile.insert') }}</h2>
        <p class="text-small text-ink-soft">{{ text('boardFile.insertHint') }}</p>
        <label class="flex w-full flex-col gap-1.5">
          <span class="text-small">{{ text('boardFile.choose') }}</span>
          <input
            type="file"
            accept=".json,application/json"
            :disabled="isBusy"
            class="w-full rounded-sm border border-edge bg-raised p-2 file:me-3 file:rounded-sm file:bg-hover file:px-3 file:py-1.5"
            @change="choose"
          />
        </label>
        <p v-if="refusal !== null" role="alert">{{ text(`boardFile.refused.${refusal}`) }}</p>
        <div
          v-if="contents !== null"
          role="status"
          class="flex w-full flex-col gap-2 rounded-md bg-sunken p-4"
        >
          <p class="text-label break-words">
            <bdi>{{ contents.name }}</bdi>
          </p>
          <p>
            {{ text('boardFile.objects', { count: contents.objects.length }) }}
            <template v-if="pictures > 0">
              {{ text('boardFile.pictures', { count: pictures }) }}
            </template>
          </p>
          <template v-if="leftOut.length > 0">
            <p>{{ text('boardFile.leftOut') }}</p>
            <ul class="list-disc ps-6 text-small">
              <li v-for="{ kind, count, reason } in leftOut" :key="`${reason} ${kind}`">
                {{
                  kind === ''
                    ? text('boardFile.nameless', { count })
                    : text(`boardFile.${reason}`, { count, kind: nameOf(kind) })
                }}
              </li>
            </ul>
          </template>
        </div>
        <UButton
          v-if="contents !== null && contents.objects.length > 0"
          :label="text('boardFile.insertNow', { count: contents.objects.length })"
          :disabled="isBusy"
          @click="insert"
        />
        <p v-if="isBusy && pictures > 0" role="status" class="text-small tabular-nums">
          {{ text('boardFile.storing', { done: stored, total: pictures }) }}
        </p>
      </section>
      <p v-if="problem !== null && problem !== ''" role="alert">{{ problem }}</p>
    </div>
  </DialogFrame>
</template>
