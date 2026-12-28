<script setup lang="ts">
import type { DemoPerson, PreferencesPatch } from '@zukumi/model/service';
import { loadDemoPersons, signInAs } from '~/api/routes';
import { partOfDay } from '~/format/time';
import AppSign from '~/look/AppSign.vue';
import AppMascot from '~/look/AppMascot.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import LanguageSelect from '~/session/LanguageSelect.vue';
import SchemeSelect from '~/session/SchemeSelect.vue';
import { internalPath } from '~/session/return-path';
import { forgetSession } from '~/session/session';

definePageMeta({ isPublic: true, areas: ['signIn'] });

const route = useRoute();
const text = useText();
const part = partOfDay(new Date().getHours());
const problemText = useProblemText();
const preferences = usePreferences();

const persons = shallowRef<DemoPerson[]>([]);
const problem = shallowRef<unknown>(null);
/** Until the first page is there. */
const chosen = shallowRef<DemoPerson | null>(null);

async function load(): Promise<void> {
  problem.value = null;
  try {
    persons.value = await loadDemoPersons();
  } catch (error) {
    problem.value = error;
  }
}

async function signIn(person: DemoPerson): Promise<void> {
  if (chosen.value !== null) return;
  chosen.value = person;
  problem.value = null;
  try {
    const target = await signInAs({
      person: person.key,
      returnTo: internalPath(route.query['returnTo']),
    });
    forgetSession();
    await navigateTo(internalPath(target));
  } catch (error) {
    problem.value = error;
  } finally {
    chosen.value = null;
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
      <div class="flex flex-wrap items-center gap-4">
        <AppMascot v-if="!problem || persons.length > 0" :pose="part" class="size-16" />
        <h1 class="min-w-0 text-display">{{ text('signIn.title') }}</h1>
      </div>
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
          :disabled="chosen !== null"
          @click="signIn(person)"
        >
          <PersonFigure :id="person.id" :color="person.color" class="h-24" />
          <span class="flex flex-col self-center pb-4">
            <span class="text-title">{{ person.name }}</span>
            <span class="text-small">{{ text(`signIn.persona.${person.persona}.role`) }}</span>
            <span class="mt-1 text-small text-ink-soft">
              {{
                chosen === person
                  ? text('signIn.signingIn')
                  : text(`signIn.persona.${person.persona}.hint`)
              }}
            </span>
          </span>
        </button>
      </li>
    </ul>

    <p role="status" class="sr-only">{{ chosen === null ? '' : text('signIn.signingIn') }}</p>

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
