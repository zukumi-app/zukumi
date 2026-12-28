<script setup lang="ts">
import { limits } from '@zukumi/model';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** One sentence for everyone. An empty field takes it away. */
const { workshop, brief } = defineProps<{ workshop: Workshop; brief: string | null }>();
/** What the person has typed and not saved, `null` for nothing. It outlives the menu. */
const draft = defineModel<string | null>('draft', { required: true });
const text = useText();
const { isBusy, attempt } = useAttempt();

const written = computed({
  get: () => draft.value ?? brief ?? '',
  set: (typed) => {
    // Back at what is saved, the field follows the changes of others again.
    draft.value = typed === (brief ?? '') ? null : typed;
  },
});
const hasChanged = computed(() => written.value.trim() !== (brief ?? ''));

async function save(): Promise<void> {
  const sent = written.value;
  const wanted = sent.trim();
  const isSaved = await attempt(() => workshop.change({ brief: wanted === '' ? null : wanted }));
  // The person may have gone on typing meanwhile.
  if (isSaved && draft.value === sent) draft.value = null;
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
