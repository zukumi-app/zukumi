<script setup lang="ts">
import type { TrashedBoard } from '@zukumi/model/service';
import { usePlaceText } from '~/teams/use-place-text';

/** A board in the trash. Its contents stay closed until it is restored. */
const { board, isBusy } = defineProps<{ board: TrashedBoard; isBusy: boolean }>();
const emit = defineEmits<{ restore: []; erase: [] }>();

const text = useText();
const formats = useFormats();
const placeText = usePlaceText();
const id = useId();

const isAsking = shallowRef(false);
const cancel = useTemplateRef<{ $el: HTMLElement }>('cancel');
const erase = useTemplateRef<{ $el: HTMLElement }>('erase');

const dateOf = (time: string) =>
  new Intl.DateTimeFormat(formats.value, { dateStyle: 'long' }).format(new Date(time));

async function ask(): Promise<void> {
  if (isBusy) return;
  isAsking.value = true;
  await nextTick();
  cancel.value?.$el.focus();
}

async function keep(): Promise<void> {
  isAsking.value = false;
  await nextTick();
  erase.value?.$el.focus();
}
</script>

<template>
  <li class="flex flex-col gap-3 py-4">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="min-w-60 flex-1">
        <h2 :id="id" class="text-label break-words">
          <bdi>{{ board.name }}</bdi>
        </h2>
        <p class="text-small text-ink-soft">
          {{ placeText.place(board.place) }}
        </p>
        <p class="text-small text-ink-soft">
          {{ text('boards.trash.since', { date: dateOf(board.trashedAt) }) }}
        </p>
        <p class="text-small text-ink-soft">
          {{
            board.isErasing
              ? text('boards.trash.erasing')
              : text('boards.trash.until', { date: dateOf(board.deletionAt) })
          }}
        </p>
      </div>
      <div v-if="!board.isErasing && !isAsking" class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('boards.trash.restore')"
          :aria-describedby="id"
          :aria-disabled="isBusy"
          @click="emit('restore')"
        />
        <UButton
          ref="erase"
          color="neutral"
          variant="ghost"
          :label="text('boards.trash.erase')"
          :aria-describedby="id"
          :aria-disabled="isBusy"
          @click="ask"
        />
      </div>
    </div>
    <div
      v-if="isAsking && !board.isErasing"
      role="group"
      :aria-labelledby="`${id}-ask`"
      class="flex flex-col gap-3"
    >
      <p :id="`${id}-ask`" class="break-words">
        {{ text('boards.trash.ask', { board: board.name }) }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          ref="cancel"
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="keep"
        />
        <UButton
          color="error"
          :label="text('boards.trash.confirm')"
          :aria-disabled="isBusy"
          @click="emit('erase')"
        />
      </div>
    </div>
  </li>
</template>
