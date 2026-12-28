import type { Language } from '@zukumi/model';
import type { Me, Preferences, PreferencesPatch } from '@zukumi/model/service';
import { computed, readonly, shallowRef } from 'vue';
import { actFor } from '../api/request';
import * as routes from '../api/routes';
import { dismissAllNotices } from '../notice/notices';
import type { OwnKeys } from '../commands/own-keys';
import { languageFor, offeredLanguage } from './language';
import { forgetMemory } from './tab-memory';

/** What the preferences act on, supplied by the framework. */
export interface PreferenceTargets {
  setLanguage: (language: string) => Promise<void>;
  setColorScheme: (scheme: Preferences['colorScheme']) => void;
  /** A choice made before signing in could not be kept at the account. */
  notKept: (error: unknown) => void;
}

const me = shallowRef<Me | null>(null);
/** Chosen on the sign-in page, where no account exists yet. */
const early = shallowRef<PreferencesPatch>({});

export const currentMe = readonly(me);
export const ownKeys = computed<OwnKeys>(() => me.value?.preferences.shortcuts ?? {});
export const isSignedIn = computed(() => me.value !== null);

export async function startSession(targets: PreferenceTargets): Promise<void> {
  const loaded = await routes.loadMe();
  actFor(loaded);
  me.value = loaded;
  const chosen = early.value;
  early.value = {};
  // No page has to wait until the choice is saved.
  if (Object.keys(chosen).length > 0) {
    changePreferences(chosen, targets).catch((error: unknown) => {
      targets.notKept(error);
    });
  }
  await applyPreferences(changed(loaded.preferences, chosen), targets);
}

/** One request after the other, so that of two changes the later one stays. */
let saving: Promise<unknown> = Promise.resolve();
let changes = 0;

/** Shows the change at once. If it cannot be saved, the former value returns. */
export async function changePreferences(
  change: PreferencesPatch,
  targets: PreferenceTargets,
): Promise<void> {
  const before = me.value;
  if (before === null) {
    early.value = { ...early.value, ...change };
    await applyChoice(change, targets);
    return;
  }
  changes += 1;
  const own = changes;
  // Whoever has signed in meanwhile keeps their own settings.
  const isSamePerson = (): boolean => me.value?.person.id === before.person.id;
  const request = saving.then(() => (isSamePerson() ? routes.savePreferences(change) : null));
  saving = request.catch(() => undefined);
  await show(changed(before.preferences, change), targets);
  try {
    const saved = await request;
    // The answer to an earlier change does not know the later ones yet.
    if (saved !== null && own === changes && isSamePerson()) await show(saved, targets);
  } catch (error) {
    const current = me.value?.preferences;
    if (current !== undefined && isSamePerson()) {
      await show(changed(current, former(before, change)), targets);
    }
    throw error;
  }
}

/** The same way the server does it: kinds of notifications one by one, everything else as a whole. */
function changed(preferences: Preferences, change: PreferencesPatch): Preferences {
  const notifications = { ...preferences.notifications, ...change.notifications };
  return { ...preferences, ...change, notifications };
}

function former({ preferences }: Me, change: PreferencesPatch): PreferencesPatch {
  return Object.fromEntries(Object.entries(preferences).filter(([key]) => key in change));
}

async function show(preferences: Preferences, targets: PreferenceTargets): Promise<void> {
  if (me.value === null) return;
  me.value = { ...me.value, preferences };
  await applyPreferences(preferences, targets);
}

/** For people who have not signed in: applies unless they or their browser have named another one. */
export async function suggestLanguage(
  language: Language,
  targets: PreferenceTargets,
): Promise<void> {
  const isKnown = me.value !== null || (early.value.language ?? null) !== null;
  if (isKnown || offeredLanguage(navigator.languages) !== null) return;
  await targets.setLanguage(language);
}

/** The administration has changed what everybody sees of the organization. */
export function showOrganization(organization: NonNullable<Me['organization']>): void {
  if (me.value !== null) me.value = { ...me.value, organization };
}

/** Learns when the session ends now, after the same person has signed in again beside this page. */
export async function refreshSessionEnd(): Promise<void> {
  // Without an answer nothing new is known.
  const loaded = await routes.loadMe().catch(() => null);
  if (me.value === null || loaded?.person.id !== me.value.person.id) return;
  me.value = { ...me.value, sessionExpiresAt: loaded.sessionExpiresAt };
}

export function forgetSession(): void {
  // On the sign-in page nobody was there, and what stands there is for whoever signs in.
  if (me.value !== null) dismissAllNotices();
  forgetMemory();
  me.value = null;
  actFor(null);
  saving = Promise.resolve();
}

async function applyPreferences(
  preferences: Preferences,
  targets: PreferenceTargets,
): Promise<void> {
  targets.setColorScheme(preferences.colorScheme);
  const byOrganization = me.value?.organization?.defaultLanguage;
  await targets.setLanguage(languageFor(preferences.language, navigator.languages, byOrganization));
}

async function applyChoice(
  { colorScheme, language }: PreferencesPatch,
  targets: PreferenceTargets,
): Promise<void> {
  if (colorScheme !== undefined) targets.setColorScheme(colorScheme);
  if (language !== undefined) await targets.setLanguage(languageFor(language, navigator.languages));
}
