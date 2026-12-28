import type { Id } from '@zukumi/model';
import { watch } from 'vue';
import { useLaterCode, type LaterCode } from '../loading/later-code';
import type { BoardComments, CommentPorts } from './board-comments';

/** The comments of a board, whose code loads as soon as the board is there. */
export function useLaterComments(
  board: Id,
  ports: CommentPorts,
): {
  comments: LaterCode<BoardComments>['code'];
  whenThere: LaterCode<BoardComments>['whenThere'];
} {
  const { code, whenThere, start } = useLaterCode(async () => {
    const { useBoardComments } = await import('./board-comments');
    return () => useBoardComments(board, ports);
  });
  watch(ports.session, () => void start(), { once: true });
  return { comments: code, whenThere };
}
