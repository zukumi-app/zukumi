import { isVeiled, type DocumentView, type Id, type Right } from '@zukumi/model';
import type { BoardEvent, Page } from '@zukumi/model/service';
import { watch } from 'vue';
import { usePages, type Pages } from './use-pages';

/** Neither veiled nor hidden along with what holds them. */
function openFrames(view: DocumentView): ReadonlySet<Id> {
  const open = [...view.ids()].filter((id) => {
    const object = view.get(id);
    return object?.kind === 'frame' && !isVeiled(object);
  });
  return new Set(open);
}

/**
 * What has happened to the board, asked for again as soon as a frame is hidden or shown, or the person
 * may do more or less. The question of a vote can tell what is in its frame.
 */
export function useEvents(
  load: (cursor: string | null) => Promise<Page<BoardEvent>>,
  /** The board as it is now. */
  view: () => DocumentView | null,
  /** What the person may do on the board. The server leaves out what they may not know. */
  right: () => Right,
): Pages<BoardEvent> {
  const pages = usePages(load, ({ id }: BoardEvent) => id);
  watch(right, () => void pages.startOver());
  let before: ReadonlySet<Id> | null = null;
  watch(
    () => {
      const now = view();
      return now === null ? null : openFrames(now);
    },
    (open, last) => {
      if (open === null) return;
      const known = before;
      before = open;
      // Nothing has been asked for yet.
      if (last === undefined) return;
      // An answer from before the board was there cannot be compared.
      if (known === null || [...known].some((id) => !open.has(id))) void pages.startOver();
      else if ([...open].some((id) => !known.has(id))) void pages.reload();
    },
    { immediate: true },
  );
  return pages;
}
