import type { BoardCopy, BoardSummary } from '@zukumi/model/service';
import { copyBoard } from '../api/routes';
import { whenAllSaved } from '../connection/saved-objects';
import { runInBackground } from '../notice/in-background';

type CopyInBackground = (
  board: Pick<BoardSummary, 'id'>,
  choice: BoardCopy,
  copied?: () => void,
) => Promise<void>;

/** Copies a board while the person goes on, and offers to open the copy. */
export function useBoardCopy(): CopyInBackground {
  const text = useText();
  const problemText = useProblemText();
  return (board, choice, copied) => {
    // Stays the same for every attempt, so that a repeated one finds the copy of the first.
    const key = crypto.randomUUID();
    return runInBackground({
      working: text('overview.copying'),
      work: async () => {
        // The board may be open, and the server copies only what it has.
        await whenAllSaved();
        const copy = await copyBoard(board.id, choice, key);
        copied?.();
        return copy;
      },
      done: ({ id, name }) => ({
        text: text('overview.copied', { board: name }),
        action: { label: text('overview.open'), run: () => void navigateTo(`/boards/${id}`) },
      }),
      failed: problemText,
      retry: text('common.retry'),
    });
  };
}
