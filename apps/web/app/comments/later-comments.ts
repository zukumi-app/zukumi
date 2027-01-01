import type { Id } from '@zukumi/model';
import type { ThreadAnchor } from '@zukumi/model/service';
import { onScopeDispose, watch } from 'vue';
import { useLaterCode, type LaterCode } from '../loading/later-code';
import { waitForField, type WaitingField } from '../loading/waiting-field';
import type { BoardComments, CommentPorts } from './board-comments';

/** The comments of a board, whose code loads as soon as the board is there. */
export function useLaterComments(
  board: Id,
  ports: CommentPorts,
): {
  comments: LaterCode<BoardComments>['code'];
  whenThere: LaterCode<BoardComments>['whenThere'];
  /** Begins a comment. What is typed before its field is there belongs to it, not to the board. */
  begin: (place: ThreadAnchor) => void;
} {
  const text = useText();
  const { code, whenThere, start } = useLaterCode(async () => {
    const { useBoardComments } = await import('./board-comments');
    return () => useBoardComments(board, ports);
  });
  watch(ports.session, () => void start(), { once: true });

  let typed: WaitingField | null = null;
  function waitForText(): void {
    if (typed?.isOpen() === true) return;
    // Whoever has gone elsewhere meanwhile goes on with the same text.
    typed = waitForField(text('common.loading'), 'keeps', undefined, typed?.takeBack());
  }
  function arrived(): void {
    typed?.arrived();
    typed = null;
  }
  onScopeDispose(arrived);

  return {
    comments: code,
    whenThere,
    begin: (place) => {
      if (code.value === null) waitForText();
      whenThere((comments) => {
        comments.begin(place);
        arrived();
      });
    },
  };
}
