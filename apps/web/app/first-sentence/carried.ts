import type { Id } from '@zukumi/model';
import type { WritingContext } from '../writing/writing-context';
import type { WritingInvitation } from '../writing/writing-invitation';

/** A field somebody already writes in while the board opens. It must never leave the document. */
export interface CarriedField {
  readonly element: HTMLTextAreaElement;
  readonly isComposing: boolean;
  /** Its text belongs to one person and one board, and nowhere else. */
  isFor: (person: Id, board: Id) => boolean;
  /** Goes on in a note of the board, which has its text from then on. */
  openOn: (context: WritingContext, invitation: WritingInvitation) => void;
  /** From now on the field belongs to the canvas under this element. */
  layOver: (parent: HTMLElement) => void;
  close: () => void;
}

/** Contains the person, so that signing out removes it. */
export const keyFor = (person: Id): string => `zukumi-first-sentence/${person}`;

let carried: CarriedField | null = null;

export function carry(field: CarriedField): void {
  leaveCarried();
  carried = field;
}

/** What belongs elsewhere stays stored until its own board opens. */
export function takeCarried(person: Id, board: Id): CarriedField | null {
  if (carried?.isFor(person, board) === false) leaveCarried();
  const field = carried;
  carried = null;
  return field;
}

/** The board does not open. What has been written stays stored until it does. */
export function leaveCarried(): void {
  carried?.close();
  carried = null;
}

/** Opens the field again if a reload has closed it before the board had the text. */
export async function recallCarried(
  person: Id,
  board: Id,
  ready: string,
  /** Whoever has left the board meanwhile would take the field along to another one. */
  isStillOpen: () => boolean,
): Promise<void> {
  if (carried !== null || !isKept(person)) return;
  const { recallSentence } = await import('./recall');
  if (!isStillOpen()) return;
  carried ??= recallSentence(person, board, ready);
}

function isKept(person: Id): boolean {
  try {
    return sessionStorage.getItem(keyFor(person)) !== null;
  } catch {
    // Without storage there is nothing to go on with.
    return false;
  }
}
