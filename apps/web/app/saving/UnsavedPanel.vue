<script setup lang="ts">
import { can, plainText, type Id, type QueuedTransaction } from '@zukumi/model';
import LateNotes from '~/rounds/LateNotes.vue';
import type { StoredHiddenNote } from '~/rounds/hidden-storage';
import type { SessionState } from '~/connection/board-session';
import type { StoredText } from '~/connection/queue-storage';
import { keptReason } from './kept-reason';

/** Everything of the person that is not on the board as they left it. */
const { state } = defineProps<{ state: SessionState }>();
const emit = defineEmits<{
  close: [];
  insert: [text: StoredText];
  forget: [id: Id];
  show: [objects: Id[]];
  understood: [];
  adopt: [transaction: Id];
  discard: [transaction: Id];
  addLate: [note: StoredHiddenNote];
  forgetLate: [id: Id];
}>();
const text = useText();
const formats = useFormats();

/** Without the right a text would leave this list and never reach the board. */
const mayEdit = computed(() => can(state.right, 'edit_objects'));

function dateOf({ createdAt }: QueuedTransaction): string {
  const format = new Intl.DateTimeFormat(formats.value, { dateStyle: 'long', timeStyle: 'short' });
  return text('saving.when', { date: format.format(createdAt) });
}

function contentOf({ texts }: QueuedTransaction): string {
  return texts.map(({ content }) => plainText(content)).join('\n');
}

const overruledObjects = computed(() => [...new Set(state.overruled.map(({ object }) => object))]);
</script>

<template>
  <USlideover :open="true" :title="text('saving.title')" @update:open="emit('close')">
    <template #body>
      <div class="flex flex-col gap-6">
        <LateNotes
          v-if="state.lateNotes.length > 0"
          :notes="state.lateNotes"
          :may-edit="mayEdit"
          @add="emit('addLate', $event)"
          @discard="emit('forgetLate', $event)"
        />
        <section v-if="state.keptTexts.length > 0" class="flex flex-col gap-4">
          <h2 class="text-title">{{ text('saving.keptTitle') }}</h2>
          <article v-for="kept in state.keptTexts" :key="kept.id" class="flex flex-col gap-3">
            <p class="text-small text-ink-soft">{{ text(keptReason(kept)) }}</p>
            <p class="rounded-note bg-note-straw p-4 whitespace-pre-wrap text-note-ink">
              {{ plainText(kept.content) }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="mayEdit"
                color="neutral"
                variant="outline"
                :label="text('saving.insert')"
                @click="emit('insert', kept)"
              />
              <UButton
                color="neutral"
                variant="ghost"
                :label="text('saving.discard')"
                @click="emit('forget', kept.id)"
              />
            </div>
          </article>
        </section>

        <section v-if="state.overruled.length > 0" class="flex flex-col gap-3">
          <h2 class="text-title">
            {{ text('saving.overruled', { count: state.overruled.length }) }}
          </h2>
          <p class="text-small text-ink-soft">{{ text('saving.overruledHint') }}</p>
          <div class="flex flex-wrap gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :label="text('saving.show')"
              @click="emit('show', overruledObjects)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              :label="text('saving.understood')"
              @click="emit('understood')"
            />
          </div>
        </section>

        <section v-if="state.undecided.length > 0" class="flex flex-col gap-4">
          <h2 class="text-title">{{ text('saving.undecidedTitle') }}</h2>
          <p class="text-small text-ink-soft">{{ text('saving.undecidedHint') }}</p>
          <article
            v-for="queued in state.undecided"
            :key="queued.transaction.id"
            class="flex flex-col gap-2 border-t border-line pt-3"
          >
            <p class="text-small">{{ dateOf(queued) }}</p>
            <p v-if="contentOf(queued)" class="whitespace-pre-wrap">{{ contentOf(queued) }}</p>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="mayEdit"
                color="neutral"
                variant="outline"
                :label="text('saving.adopt')"
                @click="emit('adopt', queued.transaction.id)"
              />
              <UButton
                color="neutral"
                variant="ghost"
                :label="text('saving.discard')"
                @click="emit('discard', queued.transaction.id)"
              />
            </div>
          </article>
        </section>
      </div>
    </template>
  </USlideover>
</template>
