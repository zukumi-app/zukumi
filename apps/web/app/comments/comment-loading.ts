import type { SessionState, TalkMessage } from '~/connection/session-contract';
import { showNotice } from '~/notice/notices';
import { setUnread } from '~/notifications/unread';
import type { Comments } from './use-comments';

const secondAttempt = 2_000;

export interface CommentLoading {
  receive: (message: TalkMessage) => void;
  /** Why the last attempt failed. */
  readonly problem: Readonly<Ref<string | null>>;
  retry: () => void;
}

/** Whoever loads after the first message of a connection misses no change. */
export function useCommentLoading(
  comments: Pick<Comments, 'load' | 'receive'>,
  session: Readonly<Ref<Pick<SessionState, 'connection'> | null>>,
): CommentLoading {
  const problemText = useProblemText();
  const problem = shallowRef<string | null>(null);
  let isCurrent = false;
  watch(
    () => session.value?.connection.type,
    (type) => {
      if (type !== 'live') isCurrent = false;
    },
    { flush: 'sync' },
  );

  async function load(): Promise<void> {
    // Once more by itself, because nobody would know what to repeat.
    await comments.load().catch(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, secondAttempt);
      });
      await comments.load();
    });
  }

  async function start(): Promise<void> {
    if (isCurrent) return;
    isCurrent = true;
    problem.value = null;
    try {
      await load();
    } catch (error) {
      isCurrent = false;
      problem.value = problemText(error);
      showNotice({ text: problem.value });
    }
  }

  return {
    receive: (message) => {
      if (message.type === 'threads') {
        comments.receive(message);
        return;
      }
      setUnread(message.unread);
      void start();
    },
    problem,
    retry: () => void start(),
  };
}
