import type { BoardObject, DocumentView, SearchHit } from '@zukumi/model';
import { computed, type ComputedRef } from 'vue';
import type { BoardSession } from '../connection/board-session';
import type { BoardSearching } from './use-board-search';

export interface ReplacingSurroundings {
  session: () => Pick<BoardSession, 'view' | 'perform' | 'textTools'> | null;
  readonly search: Pick<BoardSearching, 'query' | 'hits' | 'current' | 'refresh' | 'isOpen'>;
  /** Whether the person may change the texts of the object right now. */
  mayChange: (object: BoardObject, view: DocumentView) => boolean;
  /** Keeps the board as it is before everything is replaced. Nothing is without that. */
  secure: () => Promise<void>;
  /** Everything has been replaced that could be. */
  done: (counts: { replaced: number; left: number }) => void;
}

export interface Replacing {
  /** Hits that can be replaced. */
  readonly open: ComputedRef<ReadonlySet<SearchHit>>;
  replace: (replacement: string) => Promise<void>;
  replaceAll: (replacement: string) => Promise<void>;
}

/** Puts another text in the place of what a search has found. Every call is one step for undo. */
export function useReplacing(surroundings: ReplacingSurroundings): Replacing {
  const { session, search, mayChange, secure, done } = surroundings;
  const open = computed(() => {
    const view = session()?.view;
    const isOpen = ({ object: id, place }: SearchHit): boolean => {
      const object = view?.get(id);
      return (
        place !== null && view !== undefined && object !== undefined && mayChange(object, view)
      );
    };
    return new Set(search.hits.value.filter(isOpen));
  });

  let isSecuring = false;

  return {
    open,
    replace: async (replacement) => {
      const change = await prepare(surroundings);
      const place = search.current.value;
      const hit = search.hits.value[place];
      if (change === null || hit === undefined || !open.value.has(hit)) return;
      const replaced = await change([hit], replacement);
      search.refresh();
      const { length } = search.hits.value.filter((next) => liesWithin(next, hit, replacement));
      // Goes on behind the new text, also if it contains the word again.
      search.refresh(place + (replaced === 0 ? 1 : length));
    },
    replaceAll: async (replacement) => {
      if (isSecuring) return;
      isSecuring = true;
      try {
        const asked = search.query.value;
        await secure();
        const change = await prepare(surroundings);
        // Somebody may look for something else by now.
        if (change === null || search.query.value !== asked) return;
        const { length } = search.hits.value;
        const replaced = await change([...open.value], replacement);
        search.refresh();
        done({ replaced, left: length - replaced });
      } finally {
        isSecuring = false;
      }
    },
  };
}

/** Loads what is needed and searches again, so that all places are still right afterwards. */
async function prepare({
  session,
  search,
}: ReplacingSurroundings): Promise<
  ((hits: readonly SearchHit[], text: string) => Promise<number>) | null
> {
  const target = session();
  if (target === null) return null;
  const [{ replaceRanges }, { replaceHits }] = await Promise.all([
    target.textTools(),
    import('./replacement'),
  ]);
  // Somebody may have closed the search meanwhile.
  if (!search.isOpen.value) return null;
  search.refresh();
  return async (hits, text) => {
    const { view } = target;
    const { replaced, ...gesture } = await replaceHits(hits, text, { view, replaceRanges });
    // Many hits take a while, and the person may have left the board meanwhile.
    if (session() !== target) return 0;
    const objects = [...new Set(gesture.operations.map(({ object }) => object))];
    target.perform({ ...gesture, selectBefore: objects, selectAfter: objects });
    return replaced;
  };
}

/** Whether a hit lies in the text that has taken the place of another one. */
function liesWithin(hit: SearchHit, replaced: SearchHit, replacement: string): boolean {
  const [own, former] = [hit.place, replaced.place];
  return (
    own !== null &&
    former !== null &&
    hit.object === replaced.object &&
    own.field === former.field &&
    own.paragraph === former.paragraph &&
    own.start >= former.start &&
    own.start < former.start + replacement.length
  );
}
