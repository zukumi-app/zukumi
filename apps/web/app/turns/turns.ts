import type { Id } from '@zukumi/model';
import type { PersonRef, WorkshopPatch, WorkshopState } from '@zukumi/model/service';

type Turns = NonNullable<WorkshopState['turns']>;
type NewTurns = NonNullable<WorkshopPatch['turns']>;
type Shuffle = <T>(items: readonly T[]) => T[];

/** Whose turn it is, and who gets ready. */
export interface Turn {
  readonly now: PersonRef;
  readonly next: PersonRef | null;
  readonly number: number;
  readonly count: number;
}

export function turnOf({ people, position }: Turns): Turn | null {
  const now = people[position];
  if (now === undefined) return null;
  return {
    now,
    next: people[position + 1] ?? null,
    number: position + 1,
    count: people.length,
  };
}

/** `null` behind the last person. */
export function nextTurn(turns: Turns): NewTurns | null {
  const position = turns.position + 1;
  return position < turns.people.length ? { people: idsOf(turns), position } : null;
}

/** Whoever is skipped gets another chance at the end. `null` if nobody else is left. */
export function skipTurn(turns: Turns): NewTurns | null {
  const { position } = turns;
  const people = idsOf(turns);
  if (position + 1 >= people.length) return null;
  const [skipped = ''] = people.splice(position, 1);
  return { people: [...people, skipped], position };
}

/** Mixes only those who still follow. `null` if that would change nothing. */
export function shuffleRest(turns: Turns, shuffle: Shuffle): NewTurns | null {
  const people = idsOf(turns);
  const following = people.splice(turns.position + 1);
  if (following.length < 2) return null;
  return { people: [...people, ...shuffle(following)], position: turns.position };
}

function idsOf({ people }: Turns): Id[] {
  return people.map(({ id }) => id);
}
