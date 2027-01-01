<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { Id } from '@zukumi/model';
import type { CommentBody, PersonRef } from '@zukumi/model/service';
import { pastTime } from '~/format/time';
import AppIcon from '~/look/AppIcon.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { draftOf, type CommentDraft } from './comment-draft';
import CommentField from './CommentField.vue';
import type { WrittenComment } from './threads';
import type { Mentionable } from './use-mentionable';

/** One comment with what the person may do to it. */
const { comment, author, own, nameOf, mentionable, mayWrite, mayDelete, isBusy } = defineProps<{
  comment: WrittenComment;
  /** Unknown if the person has left. */
  author: PersonRef | undefined;
  own: Id;
  nameOf: (person: Id) => string;
  mentionable: Mentionable;
  mayWrite: boolean;
  /** Also comments of others. */
  mayDelete: boolean;
  isBusy: boolean;
}>();
const emit = defineEmits<{
  edit: [body: CommentBody];
  remove: [];
  report: [];
  invite: [person: PersonRef];
}>();
/** `null` while the comment is only shown. Kept elsewhere, so that closing the card loses nothing. */
const change = defineModel<CommentDraft | null>('change', { required: true });
const text = useText();
const formats = useFormats();
const options = useTemplateRef<HTMLButtonElement>('options');

const isOwn = computed(() => comment.author === own);
const when = computed(() => {
  const time = pastTime(comment.at, Date.now(), formats.value);
  return time.type === 'now' ? text('comments.now') : time.text;
});
const items = computed<DropdownMenuItem[]>(() => [
  ...(isOwn.value && mayWrite
    ? [
        {
          label: text('comments.edit'),
          onSelect: () => {
            change.value = { ...draftOf(comment.body, nameOf), from: comment.body };
          },
        },
      ]
    : []),
  ...((isOwn.value && mayWrite) || mayDelete
    ? [
        {
          label: text('comments.delete'),
          onSelect: () => {
            emit('remove');
          },
        },
      ]
    : []),
  // Nobody complains about their own words.
  ...(isOwn.value
    ? []
    : [
        {
          label: text('comments.report'),
          onSelect: () => {
            emit('report');
          },
        },
      ]),
]);

/** The field takes the focus with it when it closes, unless the person has gone elsewhere. */
watch(
  change,
  (now) => {
    if (now === null && document.activeElement === document.body) options.value?.focus();
  },
  { flush: 'post' },
);
</script>

<template>
  <article class="flex gap-3">
    <PersonFigure
      v-if="author"
      :id="author.id"
      :name="author.name"
      :color="author.color"
      :picture="author.picture"
      class="h-9"
    />
    <span v-else class="w-9 shrink-0" />
    <div class="min-w-0 flex-1">
      <header class="flex min-h-6 items-start gap-2">
        <p class="min-w-0 flex-1">
          <span class="text-label break-words"
            ><bdi>{{ nameOf(comment.author) }}</bdi></span
          >&#32;<time :datetime="comment.at" class="text-small text-ink-soft">{{ when }}</time>
          <span v-if="comment.isEdited" class="text-small text-ink-soft">
            {{ text('comments.edited') }}
          </span>
        </p>
        <UDropdownMenu
          v-if="items.length > 0 && !change"
          :items="items"
          :modal="false"
          :content="{ align: 'end' }"
        >
          <button
            ref="options"
            type="button"
            class="-my-1 grid size-8 shrink-0 place-items-center rounded-sm hover:bg-hover pointer-coarse:size-11"
            :aria-label="text('comments.more', { name: nameOf(comment.author) })"
          >
            <AppIcon name="more" />
          </button>
        </UDropdownMenu>
      </header>
      <CommentField
        v-if="change"
        v-model:draft="change"
        :label="text('comments.edit')"
        :action="text('comments.save')"
        :mentionable="mentionable"
        :is-busy="isBusy"
        starts-here
        @send="emit('edit', $event)"
        @invite="emit('invite', $event)"
        @keydown.esc.stop="change = null"
      >
        <template #actions>
          <UButton
            color="neutral"
            variant="ghost"
            :label="text('common.cancel')"
            @click="change = null"
          />
        </template>
      </CommentField>
      <p v-else dir="auto" class="break-words whitespace-pre-wrap">
        <template v-for="(part, index) in comment.body" :key="index">
          <template v-if="part.type === 'text'">{{ part.text }}</template>
          <span v-else class="rounded-note bg-active px-1 text-on-active">{{
            `@${nameOf(part.person)}`
          }}</span>
        </template>
      </p>
    </div>
  </article>
</template>
