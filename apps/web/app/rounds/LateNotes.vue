<script setup lang="ts">
import { isEmptyDraft, plainText, type Id } from '@zukumi/model';
import type { StoredHiddenNote } from './hidden-storage';

/** Hidden notes that came after the reveal. Only the person can decide about them. */
const { notes, mayEdit } = defineProps<{
  notes: readonly StoredHiddenNote[];
  mayEdit: boolean;
}>();
const emit = defineEmits<{ add: [note: StoredHiddenNote]; discard: [id: Id] }>();
const text = useText();

function reasonsOf({ draft, wasSaved, names }: StoredHiddenNote): string[] {
  if (isEmptyDraft(draft)) return [text('rounds.late.deleted')];
  if (wasSaved) return [text('rounds.late.earlier')];
  const isNew = text('rounds.late.new');
  return names !== 'shown' ? [isNew, text('rounds.late.single')] : [isNew];
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <h2 class="text-title">{{ text('rounds.late.title') }}</h2>
    <article v-for="note in notes" :key="note.draft.id" class="flex flex-col gap-3">
      <p v-for="reason in reasonsOf(note)" :key="reason" class="text-small text-ink-soft">
        {{ reason }}
      </p>
      <p
        v-if="note.draft.content && !isEmptyDraft(note.draft)"
        class="rounded-note bg-note-straw p-4 break-words whitespace-pre-wrap text-note-ink"
      >
        {{ plainText(note.draft.content) }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-if="mayEdit && !isEmptyDraft(note.draft)"
          color="neutral"
          variant="outline"
          :label="text(note.wasSaved ? 'rounds.late.addAnother' : 'rounds.late.add')"
          @click="emit('add', note)"
        />
        <UButton
          color="neutral"
          variant="ghost"
          :label="text(isEmptyDraft(note.draft) ? 'saving.understood' : 'rounds.late.discard')"
          @click="emit('discard', note.draft.id)"
        />
      </div>
    </article>
  </section>
</template>
