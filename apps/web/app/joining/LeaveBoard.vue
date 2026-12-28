<script setup lang="ts">
import { countWaiting } from '~/connection/kept-work';
import AppIcon from '~/look/AppIcon.vue';
import { showNotice } from '~/notice/notices';
import { endSession } from '~/session/end-session';
import { leaveAndForget } from '~/session/leave';
import { currentMe, forgetSession } from '~/session/session';

const text = useText();
const problemText = useProblemText();

/** How many changes would be lost, once the person has asked to leave. The browser may not tell. */
const unsaved = shallowRef<{ count: number | null } | null>(null);
const isBusy = shallowRef(false);

async function ask(): Promise<void> {
  if (currentMe.value === null) return;
  try {
    unsaved.value = { count: await countWaiting(currentMe.value.person.id) };
  } catch (error) {
    showNotice({ text: problemText(error) });
  }
}

function stay(): void {
  if (!isBusy.value) unsaved.value = null;
}

async function leave(): Promise<void> {
  const guest = currentMe.value?.person.id;
  if (guest === undefined || isBusy.value) return;
  isBusy.value = true;
  try {
    const { isForgotten } = await leaveAndForget(guest, endSession, async () =>
      navigateTo('/join?left'),
    );
    forgetSession();
    if (!isForgotten) showNotice({ text: text('menu.notForgotten'), stays: true });
  } catch (error) {
    showNotice({ text: problemText(error) });
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <div v-if="unsaved !== null" class="flex flex-col gap-3">
    <div role="alert" class="flex flex-col gap-3">
      <p>{{ text('guest.leaveHint') }}</p>
      <p v-if="unsaved.count === null">{{ text('guest.unsavedUnknown') }}</p>
      <p v-else-if="unsaved.count > 0">{{ text('guest.unsaved', { count: unsaved.count }) }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          :aria-disabled="isBusy"
          @click="stay"
        />
        <UButton
          color="error"
          :label="text('guest.leave')"
          :aria-disabled="isBusy"
          @click="leave"
        />
      </div>
    </div>
    <p role="status" class="text-small empty:sr-only">{{ isBusy ? text('guest.leaving') : '' }}</p>
  </div>
  <UButton v-else color="neutral" variant="ghost" :label="text('guest.leave')" @click="ask">
    <template #leading><AppIcon name="leave" /></template>
  </UButton>
</template>
