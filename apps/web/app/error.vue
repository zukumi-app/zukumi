<script setup lang="ts">
import type { NuxtError } from '#app';
import { directionFor } from '@zukumi/model';
import { ApiError } from '~/api/request';
import PlainHeader from '~/look/PlainHeader.vue';

const { error } = defineProps<{ error: NuxtError }>();
defineOptions({ name: 'ErrorPage' });

// Everybody loads this page with the first one, and hardly anybody sees it.
const AppMascot = defineAsyncComponent(() => import('~/look/AppMascot.vue'));

const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();
const isMissingPage = computed(() => error.status === 404);
const cause = computed(() => (error.cause instanceof ApiError ? error.cause : error));

function leave(): void {
  void clearError({ redirect: '/' });
}

function retry(): void {
  globalThis.location.reload();
}

// The page that sets these otherwise is not there.
useHead({
  htmlAttrs: { lang: locale, dir: () => directionFor(locale.value) },
  title: () => (isMissingPage.value ? text('error.pageTitle') : text('error.failedTitle')),
});
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PlainHeader v-if="!isMissingPage" />
    <main class="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-4 p-6">
      <div v-if="isMissingPage" class="mb-4 size-25">
        <AppMascot pose="search" class="size-full" />
      </div>
      <h1 class="text-display">
        {{ isMissingPage ? text('error.pageTitle') : text('error.failedTitle') }}
      </h1>
      <p class="text-ink-soft">{{ isMissingPage ? text('error.pageHint') : problemText(cause) }}</p>
      <div>
        <UButton v-if="isMissingPage" :label="text('common.toOverview')" @click="leave" />
        <UButton v-else :label="text('common.retry')" @click="retry" />
      </div>
    </main>
  </div>
</template>
