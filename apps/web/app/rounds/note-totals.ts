import type { Id } from '@zukumi/model';
import type { RoundProgress } from './use-board-round';

export interface NoteTotal {
  /** Name of the frame, `null` for everything outside of them. */
  readonly frame: string | null;
  readonly count: number;
}

/** How many hidden notes lie in which frame. Empty if none does, because the sum says it all then. */
export function noteTotals(
  notes: RoundProgress['notes'],
  frames: readonly { readonly id: Id; readonly name: string }[],
): NoteTotal[] {
  const counts = new Map(notes.map(({ frame, count }) => [frame, count]));
  const inFrames = frames.flatMap(({ id, name }) => {
    const count = counts.get(id) ?? 0;
    return count === 0 ? [] : [{ frame: name, count }];
  });
  if (inFrames.length === 0) return [];
  const sum = (each: readonly { readonly count: number }[]): number =>
    each.reduce((total, { count }) => total + count, 0);
  const outside = sum(notes) - sum(inFrames);
  return outside === 0 ? inFrames : [...inFrames, { frame: null, count: outside }];
}
