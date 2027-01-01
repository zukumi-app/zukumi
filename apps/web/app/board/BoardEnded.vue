<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { FinalReason } from '~/connection/live-connection';
import { hasUnsentText } from '~/connection/use-end-notice';
import { isLinkGuest } from '~/joining/link-guest';
import { signInBeside } from '~/session/renew';

/** Lies over a board that no longer gets news. What has not been saved stays on this device. */
const { reason, owner, isVisit, isWorkAtRisk } = defineProps<{
  reason: FinalReason;
  owner: string;
  /** The administration was here for a reason, which counts for an hour. */
  isVisit?: boolean;
  /** Something is neither on the server nor kept by the browser. */
  isWorkAtRisk?: boolean;
}>();
const emit = defineEmits<{
  /** It has the focus, so what lies behind it no longer needs it. */
  shown: [];
  retry: [];
  later: [];
}>();
const text = useText();

const message = useTemplateRef<HTMLElement>('message');
/** Nobody can write below this message, so it stays the same. */
const hasUnsent = hasUnsentText(document);
let focusedBefore: Element | null = null;
onMounted(() => {
  focusedBefore = document.activeElement;
  message.value?.focus();
  emit('shown');
});
onBeforeUnmount(() => {
  if (focusedBefore instanceof HTMLElement) focusedBefore.focus();
});

let stopWaiting: (() => void) | undefined;
function signIn(): void {
  stopWaiting?.();
  stopWaiting = signInBeside(() => {
    emit('retry');
  });
}
onBeforeUnmount(() => stopWaiting?.());

function reload(): void {
  globalThis.location.reload();
}
</script>

<template>
  <div class="absolute inset-0 z-20 grid place-items-center bg-scrim p-6">
    <section
      ref="message"
      role="alertdialog"
      aria-labelledby="ended"
      tabindex="-1"
      class="floating outline-none flex max-w-md flex-col gap-3 p-6"
    >
      <template v-if="isLinkGuest && (reason === 'no_access' || reason === 'signed_out')">
        <h2 id="ended" class="text-title">{{ text('ended.accessTitle') }}</h2>
        <p>{{ text('guest.endedHint', { name: owner }) }}</p>
      </template>
      <template v-else-if="reason === 'no_access' && isVisit">
        <h2 id="ended" class="text-title">{{ text('ended.visitTitle') }}</h2>
        <p>{{ text('ended.visitHint') }}</p>
        <div class="flex flex-wrap gap-2">
          <UButton :label="text('ended.visitAgain')" @click="reload" />
          <UButton color="neutral" variant="outline" :label="text('common.toOverview')" to="/" />
        </div>
      </template>
      <template v-else-if="reason === 'no_access'">
        <h2 id="ended" class="text-title">{{ text('ended.accessTitle') }}</h2>
        <p>{{ text('ended.accessHint', { name: owner }) }}</p>
        <div><UButton :label="text('common.toOverview')" to="/" /></div>
      </template>
      <template v-else-if="reason === 'signed_out'">
        <h2 id="ended" class="text-title">{{ text('ended.signedOutTitle') }}</h2>
        <p>{{ text('ended.signedOutHint') }}</p>
        <div><UButton :label="text('ended.signIn')" @click="signIn" /></div>
      </template>
      <template v-else-if="reason === 'protocol_unsupported'">
        <h2 id="ended" class="text-title">{{ text('ended.versionTitle') }}</h2>
        <p>{{ text(isWorkAtRisk ? 'ended.lostHint' : 'ended.versionHint') }}</p>
        <p v-if="hasUnsent">{{ text('ended.unsentHint') }}</p>
        <div class="flex gap-2">
          <UButton :label="text('ended.load')" @click="reload" />
          <UButton
            v-if="hasUnsent || isWorkAtRisk"
            :label="text('common.close')"
            color="neutral"
            variant="outline"
            @click="emit('later')"
          />
        </div>
      </template>
      <template v-else-if="reason === 'board_full'">
        <h2 id="ended" class="text-title">{{ text('ended.fullTitle') }}</h2>
        <p>{{ text('ended.fullHint', { count: limits.guestsPerBoard }) }}</p>
        <div><UButton :label="text('common.retry')" @click="emit('retry')" /></div>
      </template>
      <template v-else>
        <h2 id="ended" class="text-title">{{ text('ended.tabsTitle') }}</h2>
        <p>{{ text('ended.tabsHint') }}</p>
        <div><UButton :label="text('common.retry')" @click="emit('retry')" /></div>
      </template>
    </section>
  </div>
</template>
