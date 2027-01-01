<script setup lang="ts">
import { signInProblemSchema, type DemoPerson, type PreferencesPatch } from '@zukumi/model/service';
import { loadDemoPersons, signInAs, signOut } from '~/api/routes';
import { partOfDay } from '~/format/time';
import AppMascot from '~/look/AppMascot.vue';
import PlainHeader from '~/look/PlainHeader.vue';
import { showNotice } from '~/notice/notices';
import PersonFigure from '~/people/PersonFigure.vue';
import LanguageSelect from '~/session/LanguageSelect.vue';
import SchemeSelect from '~/session/SchemeSelect.vue';
import { signOutHere, stillSignedIn, type StillSignedIn } from '~/session/leave-provider';
import { internalPath } from '~/session/return-path';
import { forgetSession } from '~/session/session';

definePageMeta({ isPublic: true, areas: ['signIn', 'account'] });

const route = useRoute();
const text = useText();
const part = partOfDay(new Date().getHours());
const problemText = useProblemText();
const preferences = usePreferences();

/** Empty if everybody signs in with a provider. `null` until that is known. */
const persons = shallowRef<DemoPerson[] | null>(null);
const isDemo = computed(() => persons.value !== null && persons.value.length > 0);
const title = computed(() => text(isDemo.value ? 'signIn.title' : 'signIn.provider.title'));
/** Why the way through the provider has led back here. */
const refusal = signInProblemSchema.safeParse(route.query['problem']).data;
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

/** Leaves the page. The provider sends the browser back to where the person wanted to go. */
function goToProvider(): void {
  const query = new URLSearchParams({ returnTo: internalPath(route.query['returnTo']) });
  globalThis.location.assign(`/auth/oidc/start?${query.toString()}`);
}

const isLeaving = shallowRef(false);
/** Whose unsaved changes would go with the session, so the person decides. */
const undecided = shallowRef<StillSignedIn | null>(null);
const stayButton = useTemplateRef<{ $el: HTMLElement }>('stay');
const leaveButton = useTemplateRef<HTMLElement>('leave');

/** Whoever presses again changes nothing until the first attempt has ended. */
async function once(action: () => Promise<void>): Promise<void> {
  if (isLeaving.value) return;
  isLeaving.value = true;
  problem.value = null;
  try {
    await action();
  } catch (error) {
    problem.value = error;
  } finally {
    isLeaving.value = false;
  }
}

/** Whoever comes here may still be signed in, and nobody should be able to go on as them. */
function leaveProvider(): Promise<void> {
  return once(async () => {
    const present = await stillSignedIn();
    if (present !== null && present.unsaved !== 0) await ask(present);
    else await leave(present);
  });
}

/** The button that was pressed gives way to the question, and the other way round. */
async function ask(present: StillSignedIn): Promise<void> {
  undecided.value = present;
  await nextTick();
  stayButton.value?.$el.focus();
}

async function closeQuestion(): Promise<void> {
  undecided.value = null;
  await nextTick();
  leaveButton.value?.focus();
}

function discard(): Promise<void> {
  return once(() => leave(undecided.value));
}

async function stay(): Promise<void> {
  if (!isLeaving.value) await closeQuestion();
}

async function leave(present: StillSignedIn | null): Promise<void> {
  if (present === null) {
    // Somebody may have signed in since the question, and the cookie goes as well.
    await signOut(false);
  } else {
    const { isEnded, isForgotten } = await signOutHere(present.person);
    forgetSession();
    await closeQuestion();
    if (!isForgotten) {
      // It would go with the page. Another press leads on to the provider.
      showNotice({ text: text('menu.notForgotten'), stays: true });
      return;
    }
    // Somebody else has signed in meanwhile, and their session stays.
    if (!isEnded) {
      globalThis.location.assign('/');
      return;
    }
  }
  globalThis.location.assign('/auth/oidc/leave');
}

function choose(change: PreferencesPatch): void {
  void preferences.change(change);
}

void load();
useHead({ title });
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PlainHeader />
    <main
      class="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-10 px-4 py-10 md:px-10"
    >
      <header class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center gap-4">
          <AppMascot :pose="part" class="size-16" />
          <h1 class="min-w-0 text-display">{{ title }}</h1>
        </div>
        <p v-if="persons !== null" class="max-w-[70ch] text-ink-soft">
          {{ text(isDemo ? 'signIn.intro' : 'signIn.provider.intro') }}
        </p>
      </header>

      <div v-if="problem" role="alert" class="flex flex-wrap items-center gap-4">
        <p>{{ problemText(problem) }}</p>
        <UButton
          v-if="persons === null"
          color="neutral"
          variant="outline"
          :label="text('common.retry')"
          @click="load"
        />
      </div>
      <p v-else-if="persons === null" role="status" class="late text-ink-soft">
        {{ text('common.loading') }}
      </p>

      <section v-if="persons !== null && !isDemo" class="flex flex-col items-start gap-4">
        <p v-if="refusal !== undefined" role="alert">{{ text(`signIn.problem.${refusal}`) }}</p>
        <UButton size="xl" :label="text('signIn.provider.start')" @click="goToProvider" />
        <div v-if="undecided" role="alert" class="flex max-w-[70ch] flex-col gap-3">
          <p>
            {{
              undecided.unsaved === null
                ? text('menu.unsavedUnknown')
                : text('menu.unsaved', { count: undecided.unsaved })
            }}
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              ref="stay"
              color="neutral"
              variant="outline"
              :label="text('menu.stay')"
              :aria-disabled="isLeaving"
              @click="stay"
            />
            <UButton
              color="error"
              :label="text('menu.discard')"
              :aria-disabled="isLeaving"
              @click="discard"
            />
          </div>
        </div>
        <p v-else class="text-small text-ink-soft">
          {{ text('signIn.provider.shared') }}
          <button
            ref="leave"
            type="button"
            class="text-ink underline underline-offset-4 pointer-coarse:py-4"
            :aria-disabled="isLeaving"
            @click="leaveProvider"
          >
            {{ text('signIn.provider.leave') }}
          </button>
        </p>
      </section>

      <ul
        v-if="isDemo"
        :aria-label="text('signIn.persons')"
        class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        <li v-for="person in persons" :key="person.key">
          <button
            type="button"
            class="person flex h-full w-full items-end gap-4 rounded-note bg-raised px-4 pt-4 text-start"
            :disabled="chosen !== null"
            @click="signIn(person)"
          >
            <PersonFigure
              :id="person.id"
              :name="person.name"
              :color="person.color"
              :source="person.picture ?? null"
              class="-mt-4 h-24 self-center"
            />
            <span class="flex min-w-0 flex-col self-center pb-4 break-words">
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
          <RouterLink
            to="/privacy"
            class="text-ink underline underline-offset-4 pointer-coarse:py-4"
          >
            {{ text('signIn.privacyLink') }}
          </RouterLink>
        </p>
        <LanguageSelect class="w-40" @choose="choose({ language: $event })" />
        <SchemeSelect class="w-60" @choose="choose({ colorScheme: $event })" />
      </footer>
    </main>
  </div>
</template>

<style scoped>
.person {
  box-shadow: var(--shadow-on);
}

.person:hover {
  box-shadow: var(--shadow-above);
}
</style>
