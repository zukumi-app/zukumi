<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { Report } from '@zukumi/model/service';
import DialogFrame from '~/look/DialogFrame.vue';
import { showNotice } from '~/notice/notices';
import { useAttempt } from '~/workshop/use-attempt';
import { sendReport } from './routes';

/** Says who will see a report before it is sent, because nobody can take it back. */
const { board, reported } = defineProps<{ board: Id; reported: Report }>();
const emit = defineEmits<{ close: [] }>();
const text = useText();
const { isBusy, attempt } = useAttempt();

async function send(): Promise<void> {
  const isSent = await attempt(() => sendReport(board, reported), {
    not_found: text('reports.notThere'),
    rate_limited: text('reports.tooMany'),
  });
  if (!isSent) return;
  showNotice({ text: text('reports.sent') });
  emit('close');
}
</script>

<template>
  <DialogFrame
    :title="text('reports.ask')"
    :description="text('reports.promise')"
    @close="emit('close')"
  >
    <template #footer>
      <UButton :label="text('reports.send')" :disabled="isBusy" @click="send" />
      <UButton
        color="neutral"
        variant="outline"
        :label="text('common.cancel')"
        @click="emit('close')"
      />
    </template>
  </DialogFrame>
</template>
