<script setup lang="ts">
import { languages } from '@zukumi/model';
import ProblemReport from '~/help/ProblemReport.vue';
import { loadHelpTexts, type HelpTexts } from '~/help/texts';
import { isLinkGuest } from '~/joining/link-guest';
import ShortcutList from '~/keyboard/ShortcutList.vue';
import BackToOverview from '~/look/BackToOverview.vue';
import LoadProblem from '~/look/LoadProblem.vue';
import AppMascot from '~/look/AppMascot.vue';
import PageHeader from '~/look/PageHeader.vue';
import { currentMe, isSignedIn } from '~/session/session';

defineOptions({ name: 'HelpPage' });

definePageMeta({ isPublic: true, areas: ['board', 'boardParts', 'formatting'] });

const { locale } = useI18n();
const text = useText();
const preferences = usePreferences();
const texts = shallowRef<HelpTexts | null>(null);
const hasFailed = shallowRef(false);

async function load(): Promise<void> {
  hasFailed.value = false;
  const wanted = locale.value;
  const language = languages.find((offered) => offered === wanted) ?? 'en';
  // Without the file, the person sees that and can try again.
  const loaded = await loadHelpTexts(language).catch(() => null);
  // Another language has been chosen meanwhile.
  if (wanted !== locale.value) return;
  texts.value = loaded;
  hasFailed.value = loaded === null;
}

/** Opens in a tab of its own, which does not know the person yet. */
async function recognize(): Promise<void> {
  if (isSignedIn.value) return;
  try {
    await preferences.start();
  } catch {
    // Without a session the guides are still there, only a report needs somebody who sends it.
  }
}

watch(locale, load, { immediate: true });
void recognize();
useHead({ title: () => texts.value?.title ?? text('app.name') });
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PageHeader />
    <main class="mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <div class="mx-auto flex max-w-[70ch] flex-col gap-10">
        <BackToOverview v-if="isSignedIn && !isLinkGuest" />
        <template v-if="texts">
          <div class="flex flex-col-reverse gap-10 sm:flex-row sm:items-center sm:justify-between">
            <h1 class="text-display">{{ texts.title }}</h1>
            <AppMascot pose="help" class="size-32" />
          </div>
          <section class="flex flex-col gap-6">
            <h2 class="text-title">{{ texts.guidesTitle }}</h2>
            <div v-for="guide in texts.guides" :key="guide.title" class="flex flex-col gap-1">
              <h3 class="text-label">{{ guide.title }}</h3>
              <ol class="list-decimal ps-6">
                <li v-for="step in guide.steps" :key="step">{{ step }}</li>
              </ol>
            </div>
          </section>
          <section class="flex flex-col gap-4">
            <h2 class="text-title">{{ text('shortcuts.title') }}</h2>
            <ShortcutList :single-keys="currentMe?.preferences.singleKeyShortcuts ?? true" />
          </section>
          <section v-if="isSignedIn" class="flex flex-col gap-4">
            <h2 class="text-title">{{ texts.report.title }}</h2>
            <ProblemReport :texts="texts.report" />
          </section>
          <section class="flex flex-col gap-2">
            <h2 class="text-title">{{ texts.licenses.title }}</h2>
            <p>{{ texts.licenses.own }}</p>
            <!-- Written by the build, so it is a file and no page of the app. -->
            <a
              href="/licenses.txt"
              target="_blank"
              class="w-fit py-1.5 text-ink underline underline-offset-4 pointer-coarse:py-3"
            >
              {{ texts.licenses.others }}
            </a>
          </section>
        </template>
        <LoadProblem v-else-if="hasFailed" :reason="text('problem.offline')" @retry="load" />
      </div>
    </main>
  </div>
</template>
