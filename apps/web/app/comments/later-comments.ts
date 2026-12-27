import { watch } from 'vue';
import { useLaterCode, type LaterCode } from '../loading/later-code';
import type { useBoardComments } from './board-comments';

type BoardComments = ReturnType<typeof useBoardComments>;

/** The comments of a board, whose code loads as soon as the board is there. */
export function useLaterComments(...values: Parameters<typeof useBoardComments>): {
  comments: LaterCode<BoardComments>['code'];
  whenThere: LaterCode<BoardComments>['whenThere'];
} {
  const [, session] = values;
  const { code, whenThere, start } = useLaterCode(async () => {
    const { useBoardComments } = await import('./board-comments');
    return () => useBoardComments(...values);
  });
  watch(session, () => void start(), { once: true });
  return { comments: code, whenThere };
}
