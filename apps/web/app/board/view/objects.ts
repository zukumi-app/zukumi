import type { BoardObject, DocumentView, Id } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import { isHiding } from '~/rounds/use-open-objects';
import { copyWhenReady } from '~/sharing/clipboard';
import type { Desk } from '../desk';
import { linkedObject, objectLink } from '../opening';
import type { BoardCore } from './core';

export interface BoardObjectsPart {
  readonly isHidden: (object: string) => boolean;
  readonly selected: ComputedRef<BoardObject[]>;
  readonly boardView: ComputedRef<DocumentView | null>;
  readonly apart: { has: (object: string) => boolean; readonly takesNotes: boolean };
  readonly others: ComputedRef<BoardObject[]>;
  readonly shownDesk: ComputedRef<Desk | null>;
}

/** All objects but the selected ones. */
export function othersThan(
  selection: readonly Id[],
  view: DocumentView,
  isHidden: (object: Id) => boolean,
): BoardObject[] {
  const chosen = new Set(selection);
  // What others get must not depend on a note that only this person sees.
  const isOwn = selection.some(isHidden);
  return [...view.ids()]
    .filter((id) => !chosen.has(id) && (isOwn || !isHidden(id)))
    .flatMap((id) => view.get(id) ?? []);
}

/** The objects on the board, seen from what is selected. */
export function useBoardObjects(core: BoardCore): BoardObjectsPart {
  const { props } = core;
  const { revision } = core.state;
  const selected = computed<BoardObject[]>(() => {
    toValue(revision);
    const view = core.desk?.session?.view;
    if (view === undefined) return [];
    return (core.state.engineState.value?.selection ?? []).flatMap((id) => view.get(id) ?? []);
  });

  /** A new object with every change, so that whatever depends on the board notices. */
  const boardView = computed<DocumentView | null>(() => {
    toValue(revision);
    const view = core.desk?.session?.view;
    if (view === undefined) return null;
    return { size: view.size, get: (id) => view.get(id), ids: () => view.ids() };
  });

  /** Noticed as soon as the canvas or the board has told something. */
  const shownDesk = computed(() => {
    toValue(core.state.engineState);
    toValue(revision);
    return core.desk;
  });
  const isHidden = (object: Id): boolean => core.desk?.session?.isHidden(object) === true;
  const apart = {
    has: isHidden,
    get takesNotes() {
      return isHiding(props.round);
    },
  };
  const others = computed<BoardObject[]>(() => {
    toValue(revision);
    const view = core.desk?.session?.view;
    if (view === undefined) return [];
    return othersThan(core.state.engineState.value?.selection ?? [], view, isHidden);
  });

  return { isHidden, selected, boardView, apart, others, shownDesk };
}

export interface BoardLinksPart {
  readonly copyLink: (object: Id) => Promise<void>;
  readonly route: ReturnType<typeof useRoute>;
  readonly forgetLink: () => void;
}

/** Links to objects of this board. */
export function useBoardLinks(core: BoardCore): BoardLinksPart {
  const { props } = core;
  const route = useRoute();
  const router = useRouter();

  async function copyLink(object: Id): Promise<void> {
    const address = objectLink(globalThis.location.origin, props.board.id, object);
    const isCopied = await copyWhenReady(Promise.resolve(address));
    showNotice({
      text: isCopied
        ? core.tellers.text('link.copied')
        : core.tellers.text('link.shown', { address }),
      stays: !isCopied,
      topic: 'address',
    });
  }

  /** After a reload the last visit counts again, not the link. */
  function forgetLink(): void {
    if (linkedObject(route.hash) !== null) void router.replace({ hash: '' });
  }

  /** Links to this board work without loading it again. */
  watch(
    () => route.hash,
    (hash) => {
      const linked = linkedObject(hash);
      if (linked === null || core.desk?.session === undefined || core.desk.session === null) return;
      core.desk.showLinked(linked);
      forgetLink();
    },
  );

  return { copyLink, route, forgetLink };
}
