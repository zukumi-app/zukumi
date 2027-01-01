<script setup lang="ts">
import type { Id, Point, Rect } from '@zukumi/model';
import type { CommentBody, PersonRef, Thread } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { bringIntoSight } from '~/look/bring-into-sight';
import { useReturnFocus } from '~/look/return-focus';
import { useCoveredHeight } from '~/look/use-covered-height';
import { cardPlace } from './card-place';
import type { CommentDraft } from './comment-draft';
import CommentEntry from './CommentEntry.vue';
import CommentField from './CommentField.vue';
import { writtenIn } from './threads';
import { newKey } from './use-drafts';
import { useHeight } from './use-height';
import { useLostFocus } from './use-lost-focus';
import type { Mentionable } from './use-mentionable';

/** One thread at its pin, or the field for a new one. */
const {
  thread,
  tip,
  area,
  people,
  own,
  nameOf,
  mentionable,
  changes,
  mayWrite,
  mayDelete,
  isPaused,
  isSending,
} = defineProps<{
  /** `null` for a new one. */
  thread: Thread | null;
  /** Where the pin points to, `null` while the place is unknown. */
  tip: Point | null;
  /** Where the card may lie. */
  area: Rect;
  people: ReadonlyMap<Id, PersonRef>;
  own: Id;
  nameOf: (person: Id) => string;
  mentionable: Mentionable;
  /** Comments the person is changing. */
  changes: ReadonlyMap<string, CommentDraft>;
  mayWrite: boolean;
  mayDelete: boolean;
  /** Nobody can write comments during a hidden round. */
  isPaused: boolean;
  /** Whether the text of this draft is on its way. */
  isSending: (draft: string) => boolean;
}>();
const emit = defineEmits<{
  close: [];
  send: [body: CommentBody];
  edit: [comment: Id, body: CommentBody];
  change: [comment: Id, draft: CommentDraft | null];
  remove: [comment: Id];
  report: [comment: Id];
  resolve: [isResolved: boolean];
  copyLink: [];
  invite: [person: PersonRef];
}>();
const draft = defineModel<CommentDraft>('draft', { required: true });
const width = 320;
/** Further than this, a press on the canvas was meant to move the view. */
const stillness = 5;

const text = useText();
const card = useTemplateRef<HTMLElement>('card');
const height = useHeight(card);
const covered = useCoveredHeight();
useReturnFocus(card);
useLostFocus(card, () => {
  emit('close');
});

const comments = computed(() => (thread === null ? [] : writtenIn(thread)));
const canWrite = computed(() => mayWrite && !isPaused);
const title = computed(() => {
  if (thread === null) return text('comments.new');
  return text(thread.isResolved ? 'comments.resolved' : 'comments.one');
});
const place = computed(() => {
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const { x, y } = cardPlace(tip ?? middle, { width, height: height.value }, area);
  return {
    '--x': `${String(x)}px`,
    '--y': `${String(y)}px`,
    '--width': `${String(width)}px`,
    '--covered': `${String(covered.value)}px`,
  };
});

function onFocusin({ target }: FocusEvent): void {
  if (target instanceof Element && target !== card.value) bringIntoSight(target);
}

let pressed: Point | null = null;

function onPress({ clientX, clientY, target }: PointerEvent): void {
  const isCanvas = target instanceof Element && target.closest('[data-area="canvas"]') !== null;
  const isPin = target instanceof Element && target.closest('[data-pin]') !== null;
  pressed = isCanvas && !isPin ? { x: clientX, y: clientY } : null;
}

/** Text that is not sent yet stays and is there again when the card opens. */
function onRelease({ clientX, clientY }: PointerEvent): void {
  if (pressed === null) return;
  if (Math.hypot(clientX - pressed.x, clientY - pressed.y) < stillness) emit('close');
}

const early = { capture: true } as const;
onMounted(() => {
  document.addEventListener('pointerdown', onPress, early);
  document.addEventListener('pointerup', onRelease, early);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPress, early);
  document.removeEventListener('pointerup', onRelease, early);
});
</script>

<template>
  <section
    ref="card"
    role="dialog"
    :aria-label="title"
    tabindex="-1"
    class="card floating absolute z-20 flex flex-col outline-none"
    :style="place"
    @keydown.esc.stop="emit('close')"
    @focusin="onFocusin"
  >
    <header class="flex items-center gap-1 py-2 ps-4 pe-2">
      <h2 class="min-w-0 flex-1 text-label">{{ title }}</h2>
      <template v-if="thread">
        <BarButton
          v-if="canWrite"
          :label="text(thread.isResolved ? 'comments.reopen' : 'comments.resolve')"
          :pressed="thread.isResolved"
          @click="emit('resolve', !thread.isResolved)"
        >
          <AppIcon name="check" />
        </BarButton>
        <BarButton :label="text('comments.copyLink')" @click="emit('copyLink')">
          <AppIcon name="link" />
        </BarButton>
      </template>
      <BarButton :label="text('common.close')" @click="emit('close')">
        <AppIcon name="close" />
      </BarButton>
    </header>
    <div
      v-if="comments.length > 0"
      role="log"
      tabindex="0"
      :aria-label="text('comments.thread')"
      class="-mt-2 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pt-2 pb-3"
    >
      <CommentEntry
        v-for="comment in comments"
        :key="comment.id"
        :change="changes.get(comment.id) ?? null"
        :comment="comment"
        :author="people.get(comment.author)"
        :own="own"
        :name-of="nameOf"
        :mentionable="mentionable"
        :may-write="canWrite"
        :may-delete="mayDelete && canWrite"
        :is-busy="isSending(comment.id)"
        @update:change="emit('change', comment.id, $event)"
        @edit="emit('edit', comment.id, $event)"
        @remove="emit('remove', comment.id)"
        @report="emit('report', comment.id)"
        @invite="emit('invite', $event)"
      />
    </div>
    <p v-if="isPaused" class="border-t border-line px-4 py-3 text-small text-ink-soft">
      {{ text('comments.paused') }}
    </p>
    <CommentField
      v-else-if="mayWrite"
      v-model:draft="draft"
      class="px-4 pb-4"
      :label="text(thread ? 'comments.reply' : 'comments.write')"
      :action="text('comments.send')"
      :mentionable="mentionable"
      :is-busy="isSending(thread?.id ?? newKey)"
      :starts-here="thread === null"
      @send="emit('send', $event)"
      @invite="emit('invite', $event)"
    />
  </section>
</template>

<style scoped>
.card {
  inline-size: var(--width);
  inset-block-start: var(--y);
  left: var(--x);
  max-block-size: min(480px, calc(100% - 24px));
}

/* Like the panel, it takes the lower part of a narrow page, above the keyboard on the screen. */
@media (width < 520px) {
  .card {
    --free: calc(100% - var(--covered) - 2 * var(--zk-spacing-3));
    inline-size: auto;
    inset: auto var(--zk-spacing-3) calc(var(--covered) + var(--zk-spacing-3));
    max-block-size: min(60%, var(--free));
    overflow-y: auto;
    scroll-padding: var(--zk-spacing-2);
  }
}

/* What people write and send would have no room beside the comments. */
@media (width < 520px) and (height < 400px) {
  .card {
    max-block-size: var(--free);
  }

  .card > * {
    flex-shrink: 0;
  }
}
</style>
