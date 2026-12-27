<script setup lang="ts">
import { limits } from '@zukumi/model';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** One sentence for everyone. An empty field takes it away. */
const { workshop, brief } = defineProps<{ workshop: Workshop; brief: string | null }>();
const text = useText();
const { isBusy, attempt } = useAttempt();

const written = shallowRef(brief ?? '');
watch(
  () => brief,
  (saved) => {
    written.value = saved ?? '';
  },
);
const hasChanged = computed(() => written.value.trim() !== (brief ?? ''));

function save(): void {
  const wanted = written.value.trim();
  void attempt(() => workshop.change({ brief: wanted === '' ? null : wanted }));
}
</script>

<template>
  <form class="flex items-end gap-2" @submit.prevent="save">
    <UFormField :label="text('workshop.brief')" class="min-w-0 flex-1">
      <UInput v-model="written" :maxlength="limits.briefCharacters" class="w-full" />
    </UFormField>
    <UButton
      type="submit"
      color="neutral"
      variant="outline"
      :label="text('workshop.saveBrief')"
      :disabled="isBusy || !hasChanged"
    />
  </form>
</template>
