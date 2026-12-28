import { limits, type Id } from '@zukumi/model';
import type { BoardDetails, BoardVersion } from '@zukumi/model/service';
import { failureCode } from '../api/request';
import { copyBoard } from '../api/routes';
import { runInBackground } from '../notice/in-background';
import { useWorkshopProblemText } from '../workshop/use-attempt';
import { useMoment } from './use-moment';

export interface VersionCopySurroundings {
  readonly board: Pick<BoardDetails, 'id' | 'name'>;
  readonly version: Pick<BoardVersion, 'id' | 'at'>;
  open: (board: Id) => unknown;
}

/** Makes a board of its own from a version, while the person goes on, and offers to open it. */
export function useVersionCopy({ board, version, open }: VersionCopySurroundings): {
  isCopying: Readonly<Ref<boolean>>;
  copy: () => Promise<void>;
} {
  const text = useText();
  const momentOf = useMoment();
  const explain = useWorkshopProblemText();
  const isCopying = shallowRef(false);
  // Stays the same for every attempt, so that a repeated one finds the copy of the first.
  const key = crypto.randomUUID();

  /** Half of a character may stay at the end after shortening. */
  const nameOfCopy = () =>
    text('history.copyName', { board: board.name, date: momentOf(version.at) })
      .slice(0, limits.boardNameCharacters)
      .replace(/\p{Cs}$/u, '')
      .trim();

  function failed(error: unknown): string {
    const code = failureCode(error);
    if (code === 'not_found') return text('history.gone');
    return code === 'round_running' ? text('history.copyPaused') : explain(error);
  }

  return {
    isCopying,
    copy: async () => {
      if (isCopying.value) return;
      isCopying.value = true;
      const choice = { name: nameOfCopy(), withVoteResults: false, version: version.id };
      await runInBackground({
        working: text('overview.copying'),
        work: () => copyBoard(board.id, choice, key),
        done: ({ id, name }) => ({
          text: text('overview.copied', { board: name }),
          action: { label: text('overview.open'), run: () => void open(id) },
        }),
        failed,
        retry: text('common.retry'),
      });
      isCopying.value = false;
    },
  };
}
