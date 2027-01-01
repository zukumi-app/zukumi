import type { Id } from '@zukumi/model';
import { failureCode } from '../api/request';
import { loadMe } from '../api/routes';
import { endSession } from './end-session';

/** Somebody whose session still goes on in this browser. */
export interface StillSignedIn {
  readonly person: Id;
  /** How many changes only this browser has. `null` if it does not tell. */
  readonly unsaved: number | null;
}

/** The sign-in page has not loaded anybody, so it has to ask. */
export async function stillSignedIn(): Promise<StillSignedIn | null> {
  try {
    const { person } = await loadMe();
    const { countWaiting } = await import('../connection/kept-work');
    return { person: person.id, unsaved: await countWaiting(person.id) };
  } catch (error) {
    if (failureCode(error) === 'signed_out') return null;
    throw error;
  }
}

/** Signs out in all tabs, as the menu of the person does. The sign-in page has no board to close. */
export async function signOutHere(
  person: Id,
): Promise<{ readonly isEnded: boolean; readonly isForgotten: boolean }> {
  const { leaveAndForget } = await import('./leave');
  const { answer: isEnded, isForgotten } = await leaveAndForget(person, endSession, () =>
    Promise.resolve(),
  );
  return { isEnded, isForgotten };
}
