import type { Id } from '@zukumi/model';
import { forgetHistories } from '../connection/tab-history';
import { forgetInvitation } from '../joining/kept-invitation';
import { forgetMemory } from './tab-memory';

/** Removes what this tab has kept for the person, which would otherwise stay until it is closed. */
export function forgetTabData(person: Id): void {
  forgetMemory();
  forgetStoredData(person);
}

/** The part of it that names the person. What is in memory may belong to somebody else by now. */
export function forgetStoredData(person: Id): void {
  forgetHistories(person);
  for (const key of Object.keys(sessionStorage)) {
    if (key.includes(person)) sessionStorage.removeItem(key);
  }
}

/** The sign-in page still needs the colour scheme. The language is kept in a cookie. */
const lasting = 'zukumi-scheme';

/**
 * Removes everything kept without a name, so that the next person here does not take it over. A slash
 * marks what belongs to one person, as others may have unsent work in this browser.
 */
export function forgetHabits(): void {
  forgetInvitation();
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of Object.keys(storage)) {
      if (key !== lasting && !key.includes('/')) storage.removeItem(key);
    }
  }
}
