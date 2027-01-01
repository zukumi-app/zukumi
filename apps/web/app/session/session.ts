import type { Language } from '@zukumi/model';
import type { Me, Preferences, PreferencesPatch } from '@zukumi/model/service';
import { computed, readonly, shallowRef } from 'vue';
import { sourceLanguage } from '../../i18n/languages';
import { actFor } from '../api/request';
import * as routes from '../api/routes';
import { dismissAllNotices } from '../notice/notices';
import type { OwnKeys } from '../commands/own-keys';
import { withGridStep } from '../settings/snapping';
import { chooseEarly, earlyChoice, returnToLanguage, takeEarlyChoice } from './early-choice';
import { forgetMemory } from './tab-memory';

/** What the preferences act on, supplied by the framework. */
export interface PreferenceTargets {
  setLanguage: (language: Language) => Promise<void>;
  setColorScheme: (scheme: Preferences['colorScheme']) => void;
  /** A choice made before signing in could not be kept at the account. */
  notKept: (error: unknown) => void;
}

const me = shallowRef<Me | null>(null);

export const currentMe = readonly(me);
export const ownKeys = computed<OwnKeys>(() => me.value?.preferences.shortcuts ?? {});
export const isSignedIn = computed(() => me.value !== null);

/** Several questions about the session can be on their way, and their answers can overtake each other. */
let questions = 0;
let answered = 0;

export async function startSession(targets: PreferenceTargets): Promise<void> {
  questions += 1;
  const own = questions;
  const loaded = await routes.loadMe();
  answered = own;
  actFor(loaded);
  me.value = loaded;
  const chosen = takeEarlyChoice();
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
  asked: PreferencesPatch,
  targets: PreferenceTargets,
): Promise<void> {
  const before = me.value;
  if (before === null) {
    await chooseBeforeSignIn(asked, targets);
    return;
  }
  const change = withGridStep(before.preferences, asked);
  changes += 1;
  const own = changes;
  // Whoever has signed in meanwhile keeps their own settings.
  const isSamePerson = (): boolean => me.value?.person.id === before.person.id;
  const shown = show(changed(before.preferences, change), targets);
  // A language whose texts are missing must not be saved, or it comes back with the next visit.
  // Everything else goes out at once, because the page can be left right away.
  const isReady = change.language === undefined ? undefined : shown;
  const request = Promise.all([isReady, saving]).then(() =>
    isSamePerson() ? routes.savePreferences(change) : null,
  );
  saving = Promise.allSettled([saving, request]);
  try {
    await shown;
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

/** Whoever signs in while the texts are still loading keeps the choice. */
async function chooseBeforeSignIn(
  change: PreferencesPatch,
  targets: PreferenceTargets,
): Promise<void> {
  const earlier = earlyChoice();
  chooseEarly(change);
  try {
    await applyChoice(change, targets);
  } catch (error) {
    if (earlyChoice().language === change.language) returnToLanguage(earlier);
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

/** The own picture appears and disappears with the choice, without asking the server. */
function ownPerson({ person, picture }: Me, { showOwnPicture }: Preferences): Me['person'] {
  const { id, name, color, label } = person;
  return { id, name, color, label, ...(showOwnPicture && picture !== null && { picture }) };
}

async function show(preferences: Preferences, targets: PreferenceTargets): Promise<void> {
  if (me.value === null) return;
  me.value = { ...me.value, person: ownPerson(me.value, preferences), preferences };
  await applyPreferences(preferences, targets);
}

/** For people who have not signed in: applies unless they have chosen one themselves. */
export async function suggestLanguage(
  language: Language,
  present: (language: Language) => Promise<void>,
): Promise<void> {
  if (me.value !== null || (earlyChoice().language ?? null) !== null) return;
  await present(language);
}

/** The administration has changed what everybody sees of the organization. */
export function showOrganization(organization: NonNullable<Me['organization']>): void {
  if (me.value !== null) me.value = { ...me.value, organization };
}

/**
 * Learns anew what others decide: when the session ends, because the same person may have signed in
 * again beside this page, and what the organization allows.
 */
export async function refreshSession(): Promise<void> {
  questions += 1;
  const own = questions;
  // Without an answer nothing new is known.
  const loaded = await routes.loadMe().catch(() => null);
  if (me.value === null || loaded?.person.id !== me.value.person.id) return;
  // An older answer may still allow what has been switched off since.
  if (own < answered) return;
  answered = own;
  const { sessionExpiresAt, mayHidePointer, plugins } = loaded;
  me.value = { ...me.value, sessionExpiresAt, mayHidePointer, plugins };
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
  await targets.setLanguage(preferences.language ?? byOrganization ?? sourceLanguage);
}

async function applyChoice(
  { colorScheme, language }: PreferencesPatch,
  targets: PreferenceTargets,
): Promise<void> {
  if (colorScheme !== undefined) targets.setColorScheme(colorScheme);
  if (language !== undefined) await targets.setLanguage(language ?? sourceLanguage);
}
