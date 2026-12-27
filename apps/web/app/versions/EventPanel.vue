<script setup lang="ts">
import type { Id } from '@zukumi/model';
import SidePanel from '~/look/SidePanel.vue';
import { usePersonName } from '~/people/use-person-name';
import * as routes from './routes';
import { useEventText } from './use-event-text';
import { useMoment } from './use-moment';
import { usePages } from './use-pages';

/** What has happened to the board as a whole, never who has worked how much. */
const { board } = defineProps<{ board: Id }>();
const emit = defineEmits<{ close: [] }>();

const text = useText();
const problemText = useProblemText();
const personName = usePersonName();
const momentOf = useMoment();
const eventText = useEventText();
const { items, hasMore, problem, reload, loadMore } = usePages(
  (cursor) => routes.loadEvents(board, cursor),
  ({ id }) => id,
);

void reload();
</script>

<template>
  <SidePanel :title="text('events.title')" @close="emit('close')">
    <template #top>
      <p class="px-4 pb-3 text-small text-ink-soft">{{ text('events.hint') }}</p>
    </template>
    <p v-if="items === null && !problem" role="status" class="late px-2 py-4">
      {{ text('events.loading') }}
    </p>
    <p v-if="items?.length === 0" class="px-2 py-4 text-ink-soft">{{ text('events.none') }}</p>
    <ul v-if="items && items.length > 0" class="flex flex-col gap-3 px-2">
      <li v-for="event in items" :key="event.id" class="flex flex-col">
        <span class="break-words">{{ eventText(event) }}</span>
        <span class="text-small text-ink-soft">
          {{ momentOf(event.at) }}
          <template v-if="event.by">
            {{ text('history.by', { name: personName(event.by) }) }}
          </template>
        </span>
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
