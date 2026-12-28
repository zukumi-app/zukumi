import type { SessionState, TalkMessage } from '~/connection/session-contract';
import { showNotice } from '~/notice/notices';
import { setUnread } from '~/notifications/unread';
import type { Comments } from './use-comments';

const secondAttempt = 2_000;

/** Whoever loads after the first message of a connection misses no change. */
export function useCommentLoading(
  comments: Pick<Comments, 'load' | 'receive'>,
  session: Readonly<Ref<Pick<SessionState, 'connection'> | null>>,
): (message: TalkMessage) => void {
  const problemText = useProblemText();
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

  return (message) => {
    if (message.type === 'threads') {
      comments.receive(message);
      return;
    }
    setUnread(message.unread);
    if (isCurrent) return;
    isCurrent = true;
    load().catch((error: unknown) => {
      isCurrent = false;
      showNotice({ text: problemText(error) });
    });
  };
}
