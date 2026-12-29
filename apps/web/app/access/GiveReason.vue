<script setup lang="ts">
import type { Id } from '@zukumi/model';
import { accessReasonSchema, type AccessReason } from '@zukumi/model/service';
import { giveReason } from './routes';

/** The administration says why it opens a board of a team it does not belong to. */
const { board, name } = defineProps<{ board: Id; name: string }>();
const emit = defineEmits<{ given: [] }>();

const text = useText();
const problemText = useProblemText();
const reason = shallowRef<AccessReason | undefined>();
const isBusy = shallowRef(false);
const problem = shallowRef<unknown>(null);
const items = computed(() =>
  accessReasonSchema.options.map((value) => ({ value, label: text(`access.reason.${value}`) })),
);

async function give(): Promise<void> {
  if (reason.value === undefined || isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await giveReason(board, reason.value);
    emit('given');
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col items-start gap-4" @submit.prevent="give">
    <h1 class="text-display break-words">
      <bdi>{{ name }}</bdi>
    </h1>
    <p>{{ text('access.reasonHint') }}</p>
    <UFormField :label="text('access.reasonLabel')" class="w-full">
      <USelect
        v-bind="reason === undefined ? {} : { modelValue: reason }"
        :items="items"
        :placeholder="text('access.reasonChoose')"
        class="w-full"
        @update:model-value="reason = $event"
      />
    </UFormField>
    <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
    <div class="flex flex-wrap gap-2">
      <UButton type="submit" :label="text('access.open')" :disabled="reason === undefined" />
      <UButton to="/" color="neutral" variant="outline" :label="text('common.toOverview')" />
    </div>
  </form>
</template>
