<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import { limits, type BoardVersion, type Id } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import SidePanel from '~/look/SidePanel.vue';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import * as routes from './routes';
import { useHistoryAttempt } from './use-history-attempt';
import { useMoment } from './use-moment';
import { usePages } from './use-pages';

/** Earlier states of the board. */
const { board, opened, mayDelete } = defineProps<{
  board: Id;
  /** The version somebody is looking at. */
  opened: Id | null;
  mayDelete: boolean;
}>();
const emit = defineEmits<{ close: []; open: [version: BoardVersion] }>();

const text = useText();
const problemText = useProblemText();
const personName = usePersonName();
const momentOf = useMoment();
const { isBusy, attempt } = useHistoryAttempt();
const { items, hasMore, problem, reload, loadMore, change } = usePages(
  (cursor) => routes.loadVersions(board, cursor),
  ({ id }) => id,
);

const name = shallowRef('');
/** The version that is getting another name. */
const renamed = shallowRef<{ readonly id: Id; readonly name: string } | null>(null);

/** The version somebody is about to delete. */
const doomed = shallowRef<Id | null>(null);

const titleOf = (version: BoardVersion) => version.name ?? text(`history.kind.${version.kind}`);

async function save(): Promise<void> {
  const wanted = name.value.trim();
  if (wanted === '') return;
  const isSaved = await attempt(async () => {
    const version = await routes.saveVersion(board, wanted);
    change((versions) => [version, ...versions]);
  });
  if (!isSaved) return;
  name.value = '';
  showNotice({ text: text('history.saved', { name: wanted }) });
}

async function rename(): Promise<void> {
  const { value } = renamed;
  const wanted = value?.name.trim() ?? '';
  if (value === null || wanted === '') return;
  const isDone = await attempt(async () => {
    const version = await routes.nameVersion(board, value.id, wanted);
    change((versions) => versions.map((entry) => (entry.id === version.id ? version : entry)));
  });
  if (isDone) renamed.value = null;
}

async function remove(version: BoardVersion): Promise<void> {
  const isDone = await attempt(async () => {
    await routes.removeVersion(board, version.id);
    change((versions) => versions.filter(({ id }) => id !== version.id));
  });
  if (isDone) doomed.value = null;
}

/** The focus is still on the button of the menu. */
function keepVersion(event: KeyboardEvent): void {
  if (doomed.value === null) return;
  event.stopPropagation();
  doomed.value = null;
}

function itemsFor(version: BoardVersion): DropdownMenuItem[] {
  return [
    {
      label: text('history.rename'),
      onSelect: () => {
        doomed.value = null;
        renamed.value = { id: version.id, name: version.name ?? '' };
      },
    },
    ...(mayDelete
      ? [
          {
            label: text('history.deleteAsk'),
            onSelect: () => {
              renamed.value = null;
              doomed.value = version.id;
            },
          },
        ]
      : []),
  ];
}

defineExpose({ reload });
void reload();
</script>

<template>
  <SidePanel :title="text('history.versions')" @close="emit('close')">
    <template #top>
      <form class="flex flex-col items-start gap-3 px-4 pb-4" @submit.prevent="save">
        <UFormField :label="text('history.name')" class="w-full">
          <UInput v-model="name" :maxlength="limits.versionNameCharacters" class="w-full" />
        </UFormField>
        <UButton
          type="submit"
          color="neutral"
          variant="outline"
          :label="text('history.save')"
          :disabled="isBusy || name.trim() === ''"
        />
      </form>
    </template>
    <p v-if="items === null && !problem" role="status" class="late px-2 py-4">
      {{ text('history.loading') }}
    </p>
    <p v-if="items?.length === 0" class="px-2 py-4 text-ink-soft">{{ text('history.none') }}</p>
    <ul v-if="items && items.length > 0" class="flex flex-col gap-1">
      <li v-for="version in items" :key="version.id" @keydown.esc="keepVersion">
        <form
          v-if="renamed?.id === version.id"
          class="flex items-end gap-2 p-2"
          @submit.prevent="rename"
          @keydown.esc.stop="renamed = null"
        >
          <UInput
            :model-value="renamed.name"
            :aria-label="text('history.name')"
            :maxlength="limits.versionNameCharacters"
            autofocus
            class="min-w-0 flex-1"
            @update:model-value="renamed = { id: version.id, name: String($event) }"
          />
          <UButton type="submit" :label="text('history.keep')" :disabled="isBusy" />
        </form>
        <div v-else class="flex items-center gap-1">
          <button
            type="button"
            class="flex min-h-11 min-w-0 flex-1 flex-col rounded-md px-2 py-1.5 text-start hover:bg-hover aria-[current]:bg-active aria-[current]:text-on-active"
            :aria-current="version.id === opened ? 'true' : undefined"
            @click="emit('open', version)"
          >
            <span class="break-words" :class="{ 'text-label': version.name }">
              {{ titleOf(version) }}
            </span>
            <span class="text-small">
              {{ momentOf(version.at) }}
              <template v-if="version.by">
                {{ text('history.by', { name: personName(version.by) }) }}
              </template>
            </span>
          </button>
          <UDropdownMenu :items="itemsFor(version)" :modal="false" :content="{ align: 'end' }">
            <button
              type="button"
              class="grid size-9 shrink-0 place-items-center rounded-sm hover:bg-hover pointer-coarse:size-11"
              :aria-label="
                text('history.more', { name: titleOf(version), date: momentOf(version.at) })
              "
            >
              <AppIcon name="more" />
            </button>
          </UDropdownMenu>
        </div>
        <div v-if="doomed === version.id" role="alert" class="flex flex-col gap-2 p-2">
          <p class="text-small">{{ text('history.forGood') }}</p>
          <div class="flex flex-wrap gap-2">
            <UButton
              color="error"
              :label="text('history.delete')"
              :disabled="isBusy"
              @click="remove(version)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              :label="text('common.cancel')"
              @click="doomed = null"
            />
          </div>
        </div>
      </li>
    </ul>
    <div v-if="problem" role="alert" class="flex flex-col items-start gap-3 px-2 py-4">
      <p>{{ problemText(problem) }}</p>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('common.retry')"
        @click="items === null ? reload() : loadMore()"
      />
    </div>
    <UButton
      v-else-if="hasMore"
      color="neutral"
      variant="ghost"
      :label="text('history.older')"
      @click="loadMore"
    />
  </SidePanel>
</template>
