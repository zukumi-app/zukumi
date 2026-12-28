import type { Aside, Id, Seq } from '@zukumi/model';

/**
 * Takes a restored version back and repeats it, as long as nobody has changed the board since. A
 * version replaces the whole board, so anything newer would be lost.
 */
export function wayBack(
  { before, restored, seq }: { readonly before: Id; readonly restored: Id; readonly seq: Seq },
  /** Answers with the number of the board afterwards, `null` if it was refused. */
  restore: (version: Id, ifUnchangedSince: Seq) => Promise<Seq | null>,
): Aside {
  let last = seq;
  const bring = async (version: Id): Promise<void> => {
    last = (await restore(version, last)) ?? last;
  };
  return { undo: () => void bring(before), redo: () => void bring(restored) };
}
