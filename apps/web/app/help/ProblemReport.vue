<script setup lang="ts">
import { describeBrowser, readRequestId, sendReport } from './report';
import type { HelpTexts } from './texts';

const { texts } = defineProps<{ texts: HelpTexts['report'] }>();
const problemText = useProblemText();

const browser = describeBrowser(navigator.userAgent);
const version = useRuntimeConfig().app.buildId;
const number = shallowRef('');
const isWrong = shallowRef(false);
const isBusy = shallowRef(false);
const isSent = shallowRef(false);
const problem = shallowRef<unknown>(null);

async function send(): Promise<void> {
  const requestId = readRequestId(number.value);
  isWrong.value = requestId === undefined;
  if (requestId === undefined || isBusy.value) return;
  isBusy.value = true;
  isSent.value = false;
  problem.value = null;
  try {
    await sendReport({ requestId, browser, version });
    isSent.value = true;
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-4" novalidate @submit.prevent="send">
    <p>{{ texts.intro }}</p>
    <UFormField :label="texts.number" v-bind="isWrong ? { error: texts.numberWrong } : {}">
      <UInput v-model="number" autocomplete="off" class="w-full" />
    </UFormField>
    <dl class="flex flex-col gap-2 text-small">
      <div>
        <dt class="text-ink-soft">{{ texts.browser }}</dt>
        <dd class="break-words">{{ browser }}</dd>
      </div>
      <div>
        <dt class="text-ink-soft">{{ texts.version }}</dt>
        <dd class="break-words">{{ version }}</dd>
      </div>
    </dl>
    <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
    <p role="status" class="empty:sr-only">{{ isSent ? texts.sent : '' }}</p>
    <div>
      <UButton
        type="submit"
        color="neutral"
        variant="outline"
        :label="texts.send"
        :aria-disabled="isBusy"
      />
    </div>
  </form>
</template>
