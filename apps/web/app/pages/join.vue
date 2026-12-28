<script setup lang="ts">
import { languages, type Language } from '@zukumi/model';
import type { Invitation, Joined } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import { partOfDay } from '~/format/time';
import JoinForm from '~/joining/JoinForm.vue';
import { forgetInvitation, keepInvitation, keptInvitation } from '~/joining/kept-invitation';
import { acceptInvitation, joinAsGuest, openInvitation } from '~/joining/routes';
import AppSign from '~/look/AppSign.vue';
import AppMascot from '~/look/AppMascot.vue';
import LanguageSelect from '~/session/LanguageSelect.vue';
import { currentMe, forgetSession } from '~/session/session';

defineOptions({ name: 'JoinPage' });

definePageMeta({ isPublic: true, areas: ['joining'] });

const route = useRoute();
const router = useRouter();
const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();
const preferences = usePreferences();

const invitation = shallowRef<Invitation | { readonly state: 'unknown' | 'left' } | null>(null);
const problem = shallowRef<unknown>(null);
const isBusy = shallowRef(false);
const part = partOfDay(new Date().getHours());

async function load(): Promise<void> {
  problem.value = null;
  invitation.value = null;
  const token = keptInvitation();
  if (token === null) {
    invitation.value = { state: route.query['left'] === undefined ? 'unknown' : 'left' };
    return;
  }
  try {
    const found = await openInvitation(token);
    if (found.state === 'open' && found.you === 'guest_of_this_link') {
      await enter(await acceptInvitation(token));
      return;
    }
    if (found.state === 'open') {
      if (found.you === 'signed_in') await preferences.start();
      else await preferences.suggest(found.defaultLanguage);
    }
    invitation.value = found;
  } catch (error) {
    if (['not_found', 'invalid_request'].includes(failureCode(error))) {
      invitation.value = { state: 'unknown' };
    } else problem.value = error;
  }
}

async function enter({ board }: Joined): Promise<void> {
  forgetInvitation();
  clearNuxtState('guest-name');
  forgetSession();
  await navigateTo(`/boards/${board}`, { replace: true });
}

async function join(send: (token: string) => Promise<Joined>): Promise<void> {
  const token = keptInvitation();
  if (token === null || isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    await enter(await send(token));
  } catch (error) {
    // The link has ended while the page was open.
    if (['not_found', 'link_ended'].includes(failureCode(error))) await load();
    else problem.value = error;
  } finally {
    isBusy.value = false;
  }
}

function joinWithName(name: string): Promise<void> {
  const language = languages.find((offered) => offered === locale.value) ?? 'en';
  return join((token) => joinAsGuest({ token, name, language }));
}

async function changeLanguage(language: Language): Promise<void> {
  try {
    await preferences.change({ language });
  } catch (error) {
    problem.value = error;
  }
}

function explain(error: unknown, inviter: string): string {
  const code = failureCode(error);
  if (code === 'too_many_guests') return text('join.full');
  if (code === 'domain_not_allowed') return text('join.domainNotAllowed', { name: inviter });
  return problemText(error);
}

function signIn(): void {
  void navigateTo({ path: '/sign-in', query: { returnTo: '/join' } });
}

/** Takes the secret out of the address. */
function keep(hash: string): boolean {
  if (hash === '') return false;
  keepInvitation(hash.slice(1));
  void router.replace('/join');
  return true;
}

keep(route.hash);
onMounted(load);
// A second link opened in the same tab only changes the fragment.
watch(
  () => route.hash,
  (hash) => {
    if (keep(hash)) void load();
  },
);
useHead({ title: () => text('join.title') });
</script>

<template>
  <main class="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 px-6 py-10">
    <AppSign />
    <AppMascot v-if="!problem || invitation" :pose="part" class="size-21" />

    <template v-if="invitation?.state === 'open'">
      <header class="flex flex-col gap-2">
        <h1 class="text-display break-words">{{ invitation.boardName }}</h1>
        <p class="text-ink-soft">
          {{ text('join.invitedBy', { name: invitation.invitedBy }) }}
          {{ text(`join.may.${invitation.right}`) }}
        </p>
      </header>
      <p v-if="problem" role="alert">
        {{ explain(problem, invitation.invitedBy) }}
      </p>

      <template v-if="invitation.you === 'signed_in'">
        <p>{{ text('join.signedInAs', { name: currentMe?.person.name ?? '' }) }}</p>
        <div>
          <UButton
            :label="text('join.join')"
            :aria-disabled="isBusy"
            @click="join(acceptInvitation)"
          />
        </div>
      </template>
      <template v-else-if="invitation.guests === 'allowed'">
        <JoinForm :is-busy="isBusy" @join="joinWithName" />
        <div class="border-t border-line pt-4">
          <UButton
            color="neutral"
            variant="ghost"
            class="-ms-3"
            :label="text('join.withAccount')"
            @click="signIn"
          />
        </div>
      </template>
      <template v-else>
        <p>{{ text('join.accountNeeded') }}</p>
        <div><UButton :label="text('join.signIn')" @click="signIn" /></div>
      </template>
      <p role="status">
        <span v-if="isBusy" class="late">{{ text('join.joining') }}</span>
      </p>
    </template>

    <header v-else-if="invitation?.state === 'ended'" class="flex flex-col gap-2">
      <h1 class="text-display">{{ text('join.endedTitle') }}</h1>
      <p>{{ text('join.endedHint', { name: invitation.contact }) }}</p>
    </header>

    <header v-else-if="invitation?.state === 'unknown'" class="flex flex-col gap-2">
      <h1 class="text-display">{{ text('join.unknownTitle') }}</h1>
      <p>{{ text('join.unknownHint') }}</p>
    </header>

    <header v-else-if="invitation?.state === 'left'" class="flex flex-col gap-2">
      <h1 class="text-display">{{ text('guest.leftTitle') }}</h1>
      <p>{{ text('guest.leftHint') }}</p>
    </header>

    <template v-else-if="problem">
      <h1 class="text-display">{{ text('join.title') }}</h1>
      <div role="alert" class="flex flex-col items-start gap-4">
        <p>{{ problemText(problem) }}</p>
        <UButton :label="text('common.retry')" @click="load" />
      </div>
    </template>

    <p v-else role="status" class="late text-ink-soft">{{ text('join.loading') }}</p>

    <footer class="w-40"><LanguageSelect @choose="changeLanguage" /></footer>
  </main>
</template>
