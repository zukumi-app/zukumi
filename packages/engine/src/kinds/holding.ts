import { kinds, type BoardObject } from '@zukumi/model';

/** Whether an object is ground for others, so that what lies within has to stay reachable. */
export function holdsAnything({ kind }: Pick<BoardObject, 'kind'>): boolean {
  return kinds[kind].abilities.holds === 'any';
}
