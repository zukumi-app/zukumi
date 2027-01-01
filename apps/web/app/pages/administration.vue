<script setup lang="ts">
import { mayAdminister } from '~/administration/access';
import BackToOverview from '~/look/BackToOverview.vue';
import PageHeader from '~/look/PageHeader.vue';
import { currentMe } from '~/session/session';

defineOptions({ name: 'AdministrationPage' });

definePageMeta({
  areas: ['administration'],
  middleware: () => (mayAdminister(currentMe.value?.role) ? undefined : navigateTo('/')),
});

const text = useText();
const pages = [
  { to: '/administration', title: 'administration.pages.accounts' },
  { to: '/administration/settings', title: 'administration.pages.settings' },
  { to: '/administration/plugins', title: 'administration.pages.plugins' },
  { to: '/administration/audit', title: 'administration.pages.audit' },
] as const;

useHead({ title: () => text('administration.title') });
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PageHeader />
    <main class="mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <div class="mx-auto flex max-w-[860px] flex-col gap-10">
        <header class="flex flex-col gap-6">
          <BackToOverview />
          <div>
            <h1 class="text-display">{{ text('administration.title') }}</h1>
            <p v-if="currentMe?.organization" class="text-ink-soft break-words">
              <bdi>{{ currentMe.organization.name }}</bdi>
            </p>
          </div>
        </header>
        <nav :aria-label="text('administration.title')">
          <ul class="-mx-3 flex flex-wrap gap-1">
            <li v-for="page in pages" :key="page.to">
              <RouterLink
                :to="page.to"
                class="flex min-h-9 items-center rounded-sm px-3 text-label hover:bg-hover aria-[current=page]:bg-active aria-[current=page]:text-on-active pointer-coarse:min-h-11"
              >
                {{ text(page.title) }}
              </RouterLink>
            </li>
          </ul>
        </nav>
        <NuxtPage />
      </div>
    </main>
  </div>
</template>
