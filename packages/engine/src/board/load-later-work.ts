import type * as laterWork from './later-work.ts';

export type LaterWork = typeof laterWork;

/** Nobody changes anything with it before the board can be seen. */
export function loadLaterWork(): Promise<LaterWork> {
  return import('./later-work.ts');
}
