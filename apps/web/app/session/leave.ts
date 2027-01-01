import type { Id } from '@zukumi/model';
import { forgetPerson } from '../connection/kept-work';
import { withinTime } from '../connection/within-time';
import { tellOtherTabs } from './other-tabs';
import { forgetHabits, forgetTabData } from './tab-data';

/**
 * Ends the session and removes what this browser remembers of the person, in all tabs. Passes on the
 * answer of the first step and tells whether nothing is left.
 */
export async function leaveAndForget<T>(
  person: Id,
  end: (person: Id) => Promise<T>,
  closeBoard: () => Promise<unknown>,
): Promise<{ answer: T; isForgotten: boolean }> {
  const answer = await end(person);
  tellOtherTabs(person);
  return { answer, isForgotten: await forgetAndClose(person, closeBoard) };
}

/** The part of it that every tab has to do for itself. */
export async function forgetAndClose(
  person: Id,
  closeBoard: () => Promise<unknown>,
): Promise<boolean> {
  // Begins at once, because the next page may never load. The board closes without waiting for it.
  const first = forget(person);
  try {
    await closeBoard();
  } catch (error) {
    // The page may start anew after this, which would cut the removal short.
    await withinTime(first, false);
    throw error;
  }
  // An open board writes until it closes.
  return withinTime(forget(person), false);
}

function forget(person: Id): Promise<boolean> {
  forgetTabData(person);
  forgetHabits(person);
  return forgetPerson(person);
}
