<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { PersonRef, Thread } from '@zukumi/model/service';
import { pastTime } from '~/format/time';
import AppIcon from '~/look/AppIcon.vue';
import LoadProblem from '~/look/LoadProblem.vue';
import SidePanel from '~/look/SidePanel.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { threadFilters, writtenIn, type ReadUntil, type ThreadFilter } from './threads';
import { bodyText, filterThreads, isUnread } from './thread-list';

/** All comments of the board as a list. */
const { threads, problem, people, readUntil, own, opened, nameOf } = defineProps<{
  /** `null` until loaded. */
  threads: ReadonlyMap<Id, Thread> | null;
  /** Why they could not be loaded. */
  problem: string | null;
  people: ReadonlyMap<Id, PersonRef>;
  readUntil: ReadUntil;
  own: Id;
  opened: Id | null;
  nameOf: (person: Id) => string;
}>();
const emit = defineEmits<{ close: []; open: [thread: Id]; retry: [] }>();
const filter = defineModel<ThreadFilter>('filter', { required: true });
const text = useText();
const formats = useFormats();

function whenOf(at: string): string {
  const time = pastTime(at, Date.now(), formats.value);
  return time.type === 'now' ? text('comments.now') : time.text;
}

const entries = computed(() =>
  filterThreads(threads?.values() ?? [], filter.value, own, readUntil).flatMap((thread) => {
    const [first, ...answers] = writtenIn(thread);
    if (first === undefined) return [];
    return {
      id: thread.id,
      author: people.get(first.author),
      name: nameOf(first.author),
      excerpt: bodyText(first.body, nameOf),
      answers: answers.length,
      when: whenOf((answers.at(-1) ?? first).at),
      isUnread: isUnread(thread, own, readUntil),
      isResolved: thread.isResolved,
    };
  }),
);
</script>

<template>
  <SidePanel :title="text('comments.title')" @close="emit('close')">
    <template #top>
      <div
        role="group"
        :aria-label="text('comments.filter.label')"
        class="flex flex-wrap gap-1 px-4 pb-3"
      >
        <button
          v-for="name in threadFilters"
          :key="name"
          type="button"
          :aria-pressed="filter === name"
          class="min-h-8 rounded-sm px-3 text-small hover:bg-hover aria-pressed:bg-active aria-pressed:text-on-active pointer-coarse:min-h-11"
          @click="filter = name"
        >
          {{ text(`comments.filter.${name}`) }}
        </button>
      </div>
    </template>
    <LoadProblem
      v-if="threads === null && problem !== null"
      class="px-2 py-4"
      :reason="problem"
      @retry="emit('retry')"
    />
    <p v-else-if="threads === null" role="status" class="late px-2 py-4 text-ink-soft">
      {{ text('comments.loading') }}
    </p>
    <p v-else-if="entries.length === 0" role="status" class="px-2 py-4 text-ink-soft">
      {{ text(`comments.empty.${filter}`) }}
    </p>
    <ul v-else class="flex flex-col gap-1">
      <li v-for="entry in entries" :key="entry.id">
        <button
          type="button"
          class="flex w-full gap-3 rounded-md p-2 text-start hover:bg-hover aria-[current]:bg-active aria-[current]:text-on-active"
          :aria-current="entry.id === opened ? 'true' : undefined"
          @click="emit('open', entry.id)"
        >
          <PersonFigure
            v-if="entry.author"
            :id="entry.author.id"
            :name="entry.author.name"
            :color="entry.author.color"
            :picture="entry.author.picture"
            class="h-9"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2">
              <span class="min-w-0 truncate text-label"
                ><bdi>{{ entry.name }}</bdi></span
              >
              <AppIcon v-if="entry.isResolved" name="check" />
              <span v-if="entry.isResolved" class="sr-only">{{ text('comments.resolved') }}</span>
              <span
                v-if="entry.isUnread"
                class="ms-auto flex shrink-0 items-center gap-1.5 text-small"
              >
                <span class="size-2.5 rounded-full bg-signal" aria-hidden="true" />
                {{ text('comments.unreadOne') }}
              </span>
            </span>
            <span class="line-clamp-2 break-words"
              ><bdi>{{ entry.excerpt }}</bdi></span
            >
            <span class="text-small">
              {{ entry.when }}
              <template v-if="entry.answers > 0">
                {{ text('comments.answers', { count: entry.answers }) }}
              </template>
            </span>
          </span>
        </button>
      </li>
    </ul>
  </SidePanel>
</template>
