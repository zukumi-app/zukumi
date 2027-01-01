import type { OthersPointers } from '@zukumi/engine';
import type { Incognito } from '@zukumi/model/service';

interface Situation {
  /** The choice of the person. */
  readonly areShown: boolean;
  readonly incognito: Pick<Incognito, 'center'> | null;
  /** Whether the person presents the board to others. */
  readonly isPresenting: boolean;
}

/** Whoever draws with the laser wants to be seen, also by those who hide pointers. */
export function othersPointers({ areShown, incognito, isPresenting }: Situation): OthersPointers {
  if (areShown) return incognito?.center ?? 'moving';
  return incognito !== null || isPresenting ? 'hidden' : 'laser';
}
