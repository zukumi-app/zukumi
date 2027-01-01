import { fetchLaterParts } from '@zukumi/engine/ahead';
import type { BoardDocument, Unreadable } from '@zukumi/model';
import type { BoardDetails, FoundBoard, BoardPatch } from '@zukumi/model/service';
import * as content from '~/api/board-content';
import { ApiError } from '~/api/request';
import { changeBoard, changeFavorite, findBoard } from '~/api/routes';
import { createTurns } from '~/api/turns';
import { useChoices } from '~/api/use-choices';
import { showNotice } from '~/notice/notices';
import { refreshSession } from '~/session/session';
import type { PageBasePart, PageOpenedPart } from './surroundings';

export interface PageLoadingPart {
  readonly refresh: () => Promise<void>;
  readonly load: () => Promise<void>;
  readonly show: (found: FoundBoard) => void;
  readonly lookAgain: () => Promise<void>;
  /** What is on the board. */
  readonly loadDocument: () => Promise<BoardDocument & Unreadable>;
}

interface LoadingSurroundings {
  readonly base: Pick<PageBasePart, 'id'>;
  readonly opened: Pick<PageOpenedPart, 'board' | 'closed' | 'problem'>;
  readonly isViewMissing: boolean;
}

/** Loads the board. */
export function usePageLoading(core: LoadingSurroundings): PageLoadingPart {
  const { problem } = core.opened;
  const leaving = new AbortController();
  onBeforeUnmount(() => {
    leaving.abort();
  });
  /** Already on its way, for the next opening only. */
  let early: Promise<BoardDocument & Unreadable> | null = null;

  const askForDocument = (): Promise<BoardDocument & Unreadable> =>
    content.loadDocument(core.base.id, leaving.signal);

  function loadDocument(): Promise<BoardDocument & Unreadable> {
    const document = early ?? askForDocument();
    early = null;
    return document;
  }

  function show(found: FoundBoard): void {
    core.opened.board.value = found.needsReason ? null : found;
    core.opened.closed.value = found.needsReason ? found : null;
  }

  /** Quietly, because until somebody allows it the answer stays the same. */
  async function lookAgain(): Promise<void> {
    const found = await findBoard(core.base.id).catch(() => null);
    if (found === null || problem.value === null) return;
    problem.value = null;
    show(found);
  }

  async function load(): Promise<void> {
    // Some browsers do not ask for a file again that was missing once.
    if (core.isViewMissing) globalThis.location.reload();
    problem.value = null;
    // It takes the longest, so it does not wait for anything else.
    const document = askForDocument();
    // Whoever opens the board hears about a failure.
    document.catch(() => undefined);
    // Connectors with right angles need it for the first picture.
    void fetchLaterParts();
    // The organization may have decided something since this tab was opened.
    void refreshSession();
    try {
      const found = await findBoard(core.base.id);
      early = found.needsReason ? null : document;
      show(found);
    } catch (error) {
      problem.value = error;
    }
  }

  /**
   * Someone else has renamed the board, changed its language or changed a setting of the
   * organization. A failure only leaves the old name in place.
   */
  async function refresh(): Promise<void> {
    void refreshSession();
    const found = await findBoard(core.base.id).catch(() => null);
    if (found !== null) show(found);
  }

  return { refresh, load, show, lookAgain, loadDocument };
}

export interface PageSavingPart {
  readonly change: (patch: BoardPatch) => Promise<void>;
  readonly changesUnderWay: ShallowRef<number>;
}

interface SavingSurroundings {
  readonly base: Pick<PageBasePart, 'id' | 'problemText'>;
  readonly opened: Pick<PageOpenedPart, 'board'>;
  readonly loading: Pick<PageLoadingPart, 'refresh'>;
}

/** Changes what applies to the whole board. */
export function usePageSaving(core: SavingSurroundings): PageSavingPart {
  const { board } = core.opened;
  const changesUnderWay = shallowRef(0);
  const turns = createTurns();

  /** One after the other, because each needs the version the one before has led to. */
  function change(patch: BoardPatch): Promise<void> {
    return turns.take('board', () => save(patch));
  }

  async function save(patch: BoardPatch): Promise<void> {
    const before = board.value;
    if (before === null) return;
    changesUnderWay.value += 1;
    board.value = { ...before, ...patch };
    try {
      board.value = await changeBoard(core.base.id, patch, before.version);
    } catch (error) {
      board.value = before;
      if (error instanceof ApiError && error.code === 'version_mismatch')
        await core.loading.refresh();
      showNotice({ text: core.base.problemText(error) });
    } finally {
      changesUnderWay.value -= 1;
    }
  }

  return { change, changesUnderWay };
}

export interface PageFavoritePart {
  readonly switchFavorite: () => Promise<void>;
  readonly withChoice: (found: BoardDetails) => BoardDetails;
}

interface FavoriteSurroundings {
  readonly base: Pick<PageBasePart, 'id' | 'problemText' | 'text'>;
  readonly opened: Pick<PageOpenedPart, 'board'>;
}

/** Keeps the board among the favorites. */
export function usePageFavorite(core: FavoriteSurroundings): PageFavoritePart {
  const { board } = core.opened;
  const favorites = useChoices(
    async (_board, isFavorite: boolean) => {
      await changeFavorite(core.base.id, isFavorite);
      if (board.value !== null) board.value = { ...board.value, isFavorite };
      showNotice({
        text: core.base.text(isFavorite ? 'board.menu.favorited' : 'board.menu.unfavorited'),
      });
    },
    (error) => {
      showNotice({ text: core.base.problemText(error) });
    },
  );

  /** The board as the person has just chosen it, before the server has answered. */
  function withChoice(found: BoardDetails): BoardDetails {
    const isFavorite = favorites.waiting(core.base.id);
    return isFavorite === undefined ? found : { ...found, isFavorite };
  }

  async function switchFavorite(): Promise<void> {
    if (board.value === null) return;
    await favorites.choose(core.base.id, !withChoice(board.value).isFavorite);
  }

  return { switchFavorite, withChoice };
}
