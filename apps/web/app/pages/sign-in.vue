<script setup lang="ts">
import type { DemoPerson, PreferencesPatch } from '@zukumi/model';
import { loadDemoPersons, signInAs } from '~/api/routes';
import AppSign from '~/look/AppSign.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import LanguageSelect from '~/session/LanguageSelect.vue';
import SchemeSelect from '~/session/SchemeSelect.vue';
import { internalPath } from '~/session/return-path';
import { forgetSession } from '~/session/session';

definePageMeta({ isPublic: true, areas: ['signIn'] });

const route = useRoute();
const text = useText();
const problemText = useProblemText();
const preferences = usePreferences();

const persons = shallowRef<DemoPerson[]>([]);
const problem = shallowRef<unknown>(null);
const isBusy = shallowRef(false);

async function load(): Promise<void> {
  problem.value = null;
  try {
    persons.value = await loadDemoPersons();
  } catch (error) {
    problem.value = error;
  }
}

async function signIn({ key }: DemoPerson): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    const target = await signInAs({ person: key, returnTo: internalPath(route.query.returnTo) });
    forgetSession();
    await navigateTo(internalPath(target));
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}

function choose(change: PreferencesPatch): void {
  void preferences.change(change);
}

void load();
useHead({ title: () => text('signIn.title') });
</script>

<template>
  <main class="mx-auto flex min-h-dvh max-w-4xl flex-col justify-center gap-10 px-4 py-10 md:px-10">
    <header class="flex flex-col gap-3">
      <AppSign />
      <h1 class="text-display">{{ text('signIn.title') }}</h1>
      <p class="max-w-[70ch] text-ink-soft">{{ text('signIn.intro') }}</p>
    </header>

    <div v-if="problem" role="alert" class="flex flex-wrap items-center gap-4">
      <p>{{ problemText(problem) }}</p>
      <UButton
        v-if="persons.length === 0"
        color="neutral"
        variant="outline"
        :label="text('common.retry')"
        @click="load"
      />
    </div>

    <ul :aria-label="text('signIn.persons')" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="person in persons" :key="person.key">
        <button
          type="button"
          class="person flex h-full w-full items-end gap-4 rounded-note bg-raised px-4 pt-4 text-start"
          :disabled="isBusy"
          @click="signIn(person)"
        >
          <PersonFigure :id="person.id" :color="person.color" class="h-24" />
          <span class="flex flex-col self-center pb-4">
            <span class="text-title">{{ person.name }}</span>
            <span class="text-small">{{ text(`signIn.persona.${person.persona}.role`) }}</span>
            <span class="mt-1 text-small text-ink-soft">
              {{ text(`signIn.persona.${person.persona}.hint`) }}
            </span>
          </span>
        </button>
      </li>
    </ul>

    <footer class="flex flex-wrap items-end gap-x-6 gap-y-4">
      <p class="min-w-60 flex-1 text-small text-ink-soft">
        {{ text('signIn.privacy') }}
        <RouterLink to="/privacy" class="text-ink underline underline-offset-4 pointer-coarse:py-4">
          {{ text('signIn.privacyLink') }}
        </RouterLink>
      </p>
      <LanguageSelect class="w-40" @choose="choose({ language: $event })" />
      <SchemeSelect class="w-60" @choose="choose({ colorScheme: $event })" />
    </footer>
  </main>
</template>

<style scoped>
.person {
  box-shadow: var(--shadow-on);
}

.person:hover {
  box-shadow: var(--shadow-above);
}
</style>
