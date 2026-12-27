import type { Id } from '@zukumi/model';
import { forgetPerson } from '../connection/kept-work';
import { tellOtherTabs } from './other-tabs';
import { forgetHabits, forgetTabData } from './tab-data';

/**
 * Ends the session and removes what this browser remembers of the person, in all tabs. Passes on the
 * answer of the first step and tells whether nothing is left.
 */
export async function leaveAndForget<T>(
  person: Id,
  end: () => Promise<T>,
  closeBoard: () => Promise<unknown>,
): Promise<{ answer: T; isForgotten: boolean }> {
  const answer = await end();
  tellOtherTabs(person);
  return { answer, isForgotten: await forgetAndClose(person, closeBoard) };
}

/** The part of it that every tab has to do for itself. */
export async function forgetAndClose(
  person: Id,
  closeBoard: () => Promise<unknown>,
): Promise<boolean> {
  // At once, because the page may go away or the next one may never load.
  await forget(person);
  await closeBoard();
  // An open board writes until it closes.
  return forget(person);
}

function forget(person: Id): Promise<boolean> {
  forgetTabData(person);
  forgetHabits();
  return forgetPerson(person);
}
