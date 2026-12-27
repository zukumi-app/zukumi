<script setup lang="ts">
import type { DemoPerson, PreferencesPatch } from '@zukumi/model';
import { mayAdminister } from '~/administration/access';
import { loadDemoPersons, loadOwnData, signInAs, signOut } from '~/api/routes';
import { saveFile } from '~/api/save-file';
import { countWaiting } from '~/connection/kept-work';
import LeaveBoard from '~/joining/LeaveBoard.vue';
import { isLinkGuest } from '~/joining/link-guest';
import AppIcon from '~/look/AppIcon.vue';
import { showNotice } from '~/notice/notices';
import { unreadNotifications } from '~/notifications/unread';
import LanguageSelect from '~/session/LanguageSelect.vue';
import SchemeSelect from '~/session/SchemeSelect.vue';
import { hasAnonymousNotes } from '~/rounds/anonymous-writing';
import { endSession } from '~/session/end-session';
import { leaveAndForget } from '~/session/leave';
import { currentMe, forgetSession } from '~/session/session';
import { forgetHabits, forgetTabData } from '~/session/tab-data';
import PersonFigure from './PersonFigure.vue';
import { usePersonName } from './use-person-name';

const emit = defineEmits<{ settings: []; notifications: [] }>();

const text = useText();
const personName = usePersonName();
const problemText = useProblemText();
const preferences = usePreferences();

const others = shallowRef<DemoPerson[]>([]);

async function attempt(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    showNotice({ text: problemText(error) });
  }
}

function change(patch: PreferencesPatch): Promise<void> {
  return attempt(() => preferences.change(patch));
}

/** Unsaved changes exist only on this device and go with the session, so the person decides. */
const unsaved = shallowRef<{ count: number | null; everywhere: boolean } | null>(null);

function askToLeave(everywhere: boolean): Promise<void> {
  return attempt(async () => {
    const count = currentMe.value === null ? 0 : await countWaiting(currentMe.value.person.id);
    if (count !== 0) unsaved.value = { count, everywhere };
    else await leave(everywhere);
  });
}

async function endEverywhere(): Promise<boolean> {
  await signOut(true);
  return true;
}

function leave(everywhere: boolean): Promise<void> {
  return attempt(async () => {
    const person = currentMe.value?.person.id;
    if (person === undefined) return;
    const { answer: isEnded, isForgotten } = await leaveAndForget(
      person,
      everywhere ? endEverywhere : endSession,
      async () => navigateTo('/sign-in'),
    );
    forgetSession();
    if (everywhere) showNotice({ text: text('menu.signedOutEverywhere') });
    if (!isForgotten) showNotice({ text: text('menu.notForgotten'), stays: true });
    // Starts afresh for whoever has signed in meanwhile, unless the notice would go with the page.
    else if (!isEnded) globalThis.location.assign('/');
  });
}

function download(): Promise<void> {
  return attempt(async () => {
    saveFile(await loadOwnData(), 'zukumi-data.json');
  });
}

function become({ key }: DemoPerson): Promise<void> {
  return attempt(async () => {
    const former = currentMe.value?.person.id;
    await signInAs({ person: key });
    if (former !== undefined) forgetTabData(former);
    forgetHabits();
    // Starts afresh, so that nothing of the former person stays on the page.
    globalThis.location.assign('/');
  });
}

if (!isLinkGuest.value) {
  void attempt(async () => {
    const persons = await loadDemoPersons();
    others.value = persons.filter(({ id }) => id !== currentMe.value?.person.id);
  });
}
</script>

<template>
  <div
    v-if="currentMe"
    class="flex max-h-(--reka-popover-content-available-height) w-80 flex-col gap-4 overflow-y-auto p-4"
  >
    <div class="flex items-center gap-3">
      <PersonFigure :id="currentMe.person.id" :color="currentMe.person.color" class="h-14" />
      <div class="min-w-0">
        <p class="truncate text-title">{{ personName(currentMe.person) }}</p>
        <p class="text-small text-ink-soft">{{ text(`role.${currentMe.role}`) }}</p>
        <p v-if="currentMe.organization" class="text-small text-ink-soft break-words">
          {{ currentMe.organization.name }}
        </p>
      </div>
    </div>

    <UButton
      color="neutral"
      variant="outline"
      class="justify-start"
      :label="text('menu.notifications')"
      @click="emit('notifications')"
    >
      <template #leading><AppIcon name="bell" /></template>
      <template v-if="unreadNotifications > 0" #trailing>
        <span
          class="ms-auto grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-tiny text-on-signal tabular-nums"
        >
          <span aria-hidden="true">{{ unreadNotifications }}</span>
          <span class="sr-only">{{ text('menu.unread', { count: unreadNotifications }) }}</span>
        </span>
      </template>
    </UButton>

    <section :aria-label="text('menu.settings')" class="flex flex-col gap-3">
      <LanguageSelect @choose="change({ language: $event })" />
      <SchemeSelect @choose="change({ colorScheme: $event })" />
      <!-- A switch reads its name for screen readers only once, so another language needs a new one. -->
      <UButton
        color="neutral"
        variant="outline"
        class="justify-start"
        :label="text('menu.mySpace')"
        @click="emit('settings')"
      >
        <template #leading><AppIcon name="settings" /></template>
      </UButton>
    </section>

    <div class="-mb-2 flex flex-col items-start gap-1 border-t border-line pt-3">
      <UButton
        v-if="mayAdminister(currentMe.role)"
        to="/administration"
        color="neutral"
        variant="ghost"
        :label="text('menu.administration')"
      >
        <template #leading><AppIcon name="organization" /></template>
      </UButton>
      <UButton
        v-if="!isLinkGuest"
        color="neutral"
        variant="ghost"
        :label="text('menu.ownData')"
        @click="download"
      >
        <template #leading><AppIcon name="download" /></template>
      </UButton>
      <!-- The board stays open next to it. -->
      <UButton
        to="/help"
        target="_blank"
        color="neutral"
        variant="ghost"
        :label="text('menu.help')"
      >
        <template #leading><AppIcon name="help" /></template>
      </UButton>
    </div>
    <p v-if="hasAnonymousNotes" class="border-t border-line pt-3 text-small">
      {{ text('menu.signOutHidden') }}
    </p>
    <div v-if="isLinkGuest" class="border-t border-line pt-3"><LeaveBoard /></div>
    <div v-else-if="unsaved" role="alert" class="flex flex-col gap-3 border-t border-line pt-4">
      <p>
        {{
          unsaved.count === null
            ? text('menu.unsavedUnknown')
            : text('menu.unsaved', { count: unsaved.count })
        }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('menu.stay')"
          @click="unsaved = null"
        />
        <UButton color="error" :label="text('menu.discard')" @click="leave(unsaved.everywhere)" />
      </div>
    </div>
    <div v-else class="flex flex-col items-start gap-1 border-t border-line pt-3">
      <UButton
        color="neutral"
        variant="ghost"
        :label="text('menu.signOut')"
        @click="askToLeave(false)"
      >
        <template #leading><AppIcon name="leave" /></template>
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        :label="text('menu.signOutEverywhere')"
        class="ps-10"
        @click="askToLeave(true)"
      />
    </div>
    <!-- Exists only with invented people, so it stands behind everything else. -->
    <section v-if="others.length > 0" class="flex flex-col gap-2 border-t border-line pt-4">
      <h2 class="flex items-center gap-2 text-small text-ink-soft">
        <AppIcon name="swap" />
        {{ text('menu.switchTo') }}
      </h2>
      <ul class="-mx-2">
        <li v-for="person in others" :key="person.key">
          <button
            type="button"
            class="flex w-full items-center gap-3 rounded-sm px-2 py-1 text-start hover:bg-hover pointer-coarse:min-h-11"
            @click="become(person)"
          >
            <PersonFigure :id="person.id" :color="person.color" class="h-8" />
            <span class="truncate">{{ person.name }}</span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
