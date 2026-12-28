<script setup lang="ts">
import { announcement } from '~/announce/announcer';
import { useExpiry } from '~/connection/use-expiry';
import { provideControlTexts } from '~/look/control-texts';
import { useLaterParts } from '~/loading/use-later-parts';
import NoticeArea from '~/notice/NoticeArea.vue';
import {
  areNotificationsOpen,
  closeNotifications,
  setUnread,
  watchUnread,
} from '~/notifications/unread';
import { currentMe, isSignedIn } from '~/session/session';
import { useLeftElsewhere } from '~/session/use-left-elsewhere';
import { useSessionWarning } from '~/session/use-session-warning';
import { closeMySpace, isMySpaceOpen } from '~/settings/my-space';
import { lookOfPage } from '~/settings/page-look';
import { useSettingsHint } from '~/settings/use-settings-hint';

const withTexts = useAreaLoader();
const { rarePart } = useLaterParts();
const MySpace = rarePart(
  withTexts(['settings', 'board', 'boardParts'], () => import('~/settings/MySpace.vue')),
);

// Shown at the earliest after half a second, so it may arrive after everything else.
const TooltipLayer = rarePart(() => import('~/look/TooltipLayer.vue'));

const NotificationPanel = rarePart(
  withTexts(['notifications', 'sharing'], () => import('~/notifications/NotificationPanel.vue')),
);

let stopWatching: (() => void) | undefined;
watch(
  isSignedIn,
  (isHere) => {
    stopWatching?.();
    stopWatching = isHere ? watchUnread() : undefined;
    if (!isHere) setUnread(0);
  },
  { immediate: true },
);
onBeforeUnmount(() => stopWatching?.());

const { locale } = useI18n();
const text = useText();
provideControlTexts();
useExpiry();
useLeftElsewhere();
useSessionWarning();
useSettingsHint();

useHead({
  htmlAttrs: { lang: locale, class: () => lookOfPage(currentMe.value?.preferences) },
  title: () => text('app.name'),
});
</script>

<template>
  <NuxtPage />
  <MySpace v-if="isMySpaceOpen" @close="closeMySpace" />
  <NotificationPanel v-if="areNotificationsOpen" @close="closeNotifications" />
  <NoticeArea />
  <TooltipLayer />
  <p class="sr-only" aria-live="polite">{{ announcement }}</p>
</template>
