<script setup lang="ts">
import type { Id } from '@zukumi/model';
import { askForAccess } from './routes';

/** The answer is the same whether the board exists or not, so it gives nothing away. */
const { board } = defineProps<{ board: Id }>();
/** Time to see whether somebody has allowed it. */
const emit = defineEmits<{ look: [] }>();

const pause = 5_000;

const text = useText();
const problemText = useProblemText();
const isSent = shallowRef(false);
const isBusy = shallowRef(false);
const problem = shallowRef<unknown>(null);

async function ask(): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await askForAccess(board);
    isSent.value = true;
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}

let timer: ReturnType<typeof setInterval> | undefined;

function look(): void {
  if (document.visibilityState === 'visible') emit('look');
}

watch(isSent, () => {
  timer = setInterval(look, pause);
  document.addEventListener('visibilitychange', look);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  document.removeEventListener('visibilitychange', look);
});
</script>

<template>
  <div
    class="flex flex-col items-start gap-2"
    :class="{ 'order-last w-full items-center': isSent }"
  >
    <UButton
      v-if="!isSent"
      color="neutral"
      variant="outline"
      :label="text('access.ask')"
      @click="ask"
    />
    <p role="status" class="empty:sr-only">{{ isSent ? text('access.asked') : '' }}</p>
    <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
  </div>
</template>
