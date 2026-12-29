import type { Run } from '../instances.ts';

/** One call to the graphics card, for rectangles that lie one after the other. */
export interface Draw {
  /** The ground changes nothing that can be seen, but tells markers whether it is bright. */
  readonly way: 'board' | 'darken' | 'ground' | 'shine';
  readonly first: number;
  readonly count: number;
  /** Which picture the rectangles show, if they show one. */
  readonly picture: string | null;
}

/**
 * Markers keep the darker value of each channel, so dark letters stay as they are and nothing is
 * marked twice. On dark ground they keep the lighter one, for which they have to know the ground.
 */
export function drawsOf(runs: readonly Run[], knowsGround: boolean): Draw[] {
  const draws: Draw[] = [];
  let first = 0;
  // Everything before is known as ground.
  let known = 0;
  const add = (way: Draw['way'], from: number, count: number, picture: string | null = null) => {
    if (count > 0) draws.push({ way, first: from, count, picture });
  };
  for (const { look, count } of runs) {
    if (look !== 'marker') {
      add('board', first, count, look === 'plain' ? null : look.picture);
    } else if (count > 0) {
      if (knowsGround) add('ground', known, first - known);
      add('darken', first, count);
      if (knowsGround) add('shine', first, count);
      known = first + count;
    }
    first += count;
  }
  if (knowsGround) add('ground', known, first - known);
  return draws;
}
