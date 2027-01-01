<script setup lang="ts">
import type { DocumentView, Id } from '@zukumi/model';
import type { DeletedStep } from '@zukumi/model/service';
import { shortTextOr } from '~/announce/describe-change';
import { failureCode } from '~/api/request';
import LoadProblem from '~/look/LoadProblem.vue';
import SidePanel from '~/look/SidePanel.vue';
import { pictureOf } from '~/overview/picture';
import PreviewPicture from '~/overview/PreviewPicture.vue';
import * as routes from './routes';
import { useDeletedSteps } from './use-deleted-steps';
import { useHistoryAttempt } from './use-history-attempt';
import { useMoment } from './use-moment';

/** What was deleted from the board and can still come back. */
const { board, mayErase, viewNow } = defineProps<{
  board: Id;
  /** For good, also from versions. */
  mayErase: boolean;
  /** The board as it is now. */
  viewNow: () => DocumentView | null;
}>();
const emit = defineEmits<{ close: []; restore: [objects: readonly Id[]] }>();

const text = useText();
const problemText = useProblemText();
const momentOf = useMoment();
const formats = useFormats();
const id = useId();
const { isBusy, attempt } = useHistoryAttempt();
/** The organization decides about it. `null` until the first answer. */
const keptDays = shallowRef<number | null>(null);
const { items, hasMore, problem, reload, loadMore, change } = useDeletedSteps(
  async (cursor) => {
    const page = await routes.loadDeleted(board, cursor);
    keptDays.value = page.keptDays;
    return page;
  },
  () => viewNow(),
);
const mostNames = 5;
/** Asks once more, because nobody can undo it. */
const doomed = shallowRef<DeletedStep | null>(null);
/** A new list needs a new decision. */
watch(items, (shown) => {
  if (shown === null) doomed.value = null;
});

/** In words what the picture shows. More would take too long to listen to. */
function contentsOf({ objects }: DeletedStep): string {
  const names = objects
    .slice(0, mostNames)
    .map((object) => shortTextOr(object, text(`kind.${object.kind}`)));
  return new Intl.ListFormat(formats.value).format(names);
}

const steps = computed(() =>
  (items.value ?? []).map((step) => ({
    step,
    picture: step.objects.length === 0 ? null : pictureOf(step.objects),
    contents: contentsOf(step),
    described: `${id}-${String(step.seq)}`,
  })),
);

function leaveOut({ seq }: DeletedStep): void {
  change((shown) => shown.filter((step) => step.seq !== seq));
}

function restore(step: DeletedStep): void {
  emit('restore', step.ids);
  leaveOut(step);
}

async function erase(step: DeletedStep): Promise<void> {
  const isErased = await attempt(
    async () => {
      try {
        await routes.eraseDeleted(board, step);
      } catch (error) {
        // What the step has now needs a new decision.
        if (failureCode(error) === 'version_mismatch') {
          doomed.value = null;
          await reload();
        }
        throw error;
      }
    },
    { version_mismatch: text('problem.version_mismatch') },
  );
  if (!isErased) return;
  doomed.value = null;
  leaveOut(step);
}

void reload();
</script>

<template>
  <SidePanel :title="text('deleted.title')" @close="emit('close')">
    <template #top>
      <p v-if="keptDays !== null" class="px-4 pb-3 text-small text-ink-soft">
        {{ text('deleted.hint', { count: keptDays }) }}
      </p>
    </template>
    <p v-if="items === null && !problem" role="status" class="late px-2 py-4 text-ink-soft">
      {{ text('deleted.loading') }}
    </p>
    <p v-if="items?.length === 0 && keptDays !== null" class="px-2 py-4 text-ink-soft">
      {{ text('deleted.none', { count: keptDays }) }}
    </p>
    <ul v-if="steps.length > 0" class="flex flex-col gap-4 px-2">
      <li
        v-for="{ step, picture, contents, described } in steps"
        :key="step.seq"
        class="flex flex-col gap-2"
      >
        <div v-if="picture" class="h-32 w-full overflow-hidden rounded-frame bg-canvas">
          <PreviewPicture :picture="picture" />
        </div>
        <div :id="described">
          <p>
            {{ text('deleted.objects', { count: step.ids.length }) }}
            <span class="text-small text-ink-soft">{{ momentOf(step.at) }}</span>
          </p>
          <p class="sr-only">{{ contents }}</p>
        </div>
        <div v-if="doomed?.seq === step.seq" role="alert" class="flex flex-col gap-2">
          <p class="text-small">{{ text('deleted.forGood') }}</p>
          <div class="flex flex-wrap gap-2">
            <UButton
              color="error"
              :label="text('deleted.erase')"
              :aria-describedby="described"
              :disabled="isBusy"
              @click="erase(step)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              :label="text('common.cancel')"
              @click="doomed = null"
            />
          </div>
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            :label="text('deleted.restore')"
            :aria-describedby="described"
            @click="restore(step)"
          />
          <UButton
            v-if="mayErase"
            color="neutral"
            variant="ghost"
            :label="text('deleted.eraseAsk')"
            :aria-describedby="described"
            @click="doomed = step"
          />
        </div>
      </li>
    </ul>
    <LoadProblem
      v-if="problem"
      class="px-2 py-4"
      :reason="problemText(problem)"
      @retry="items === null ? reload() : loadMore()"
    />
    <UButton
      v-else-if="hasMore"
      color="neutral"
      variant="ghost"
      :label="text('history.older')"
      @click="loadMore"
    />
  </SidePanel>
</template>
