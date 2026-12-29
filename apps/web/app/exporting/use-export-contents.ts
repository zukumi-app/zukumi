import type { DocumentView, Id } from '@zukumi/model';
import { computed, type ComputedRef } from 'vue';
import { shortTextOr } from '../announce/describe-change';
import { framesInOrder } from '../frames/frame-order';
import type { Contents } from './choices';

/** What can be chosen from the board as it was at the beginning, as long as it can still be seen. */
export function useExportContents(
  view: () => DocumentView,
  selection: readonly Id[],
  untitled: (number: number) => string,
): {
  readonly contents: ComputedRef<Contents>;
  /** Of the frames, in their order. */
  readonly titles: ComputedRef<string[]>;
} {
  const before = view();
  const allFrames = framesInOrder([...before.ids()].flatMap((id) => before.get(id) ?? []));
  const isThere = (id: Id): boolean => view().get(id) !== undefined;
  const frames = computed(() => allFrames.filter(({ id }) => isThere(id)));
  return {
    contents: computed(() => ({
      selection: selection.filter(isThere),
      frames: frames.value.map(({ id }) => id),
    })),
    titles: computed(() =>
      frames.value.map((object, index) => shortTextOr(object, untitled(index + 1))),
    ),
  };
}
