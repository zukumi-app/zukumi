import { limits, type BoardDetails, type BoardVersion, type Id } from '@zukumi/model';
import { copyBoard } from '../api/routes';
import { useAttempt } from '../workshop/use-attempt';
import { useMoment } from './use-moment';

export interface VersionCopySurroundings {
  readonly board: Pick<BoardDetails, 'id' | 'name'>;
  readonly version: Pick<BoardVersion, 'id' | 'at'>;
  open(board: Id): unknown;
}

/** Makes a board of its own from a version and opens it. */
export function useVersionCopy({ board, version, open }: VersionCopySurroundings): {
  isCopying: Readonly<Ref<boolean>>;
  copy: () => Promise<void>;
} {
  const text = useText();
  const momentOf = useMoment();
  const { isBusy, attempt } = useAttempt();
  // Stays the same for every attempt, so that a repeated one finds the copy of the first.
  const key = crypto.randomUUID();

  /** Half of a character may stay at the end after shortening. */
  const nameOfCopy = () =>
    text('history.copyName', { board: board.name, date: momentOf(version.at) })
      .slice(0, limits.boardNameCharacters)
      .replace(/\p{Cs}$/u, '')
      .trim();

  return {
    isCopying: isBusy,
    copy: async () => {
      let created: Id | null = null;
      const isDone = await attempt(
        async () => {
          const choice = { name: nameOfCopy(), withVoteResults: false, version: version.id };
          created = (await copyBoard(board.id, choice, key)).id;
        },
        { not_found: text('history.gone'), round_running: text('history.copyPaused') },
      );
      if (isDone && created !== null) await open(created);
    },
  };
}
