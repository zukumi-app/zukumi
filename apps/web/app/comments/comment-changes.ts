import type { Id } from '@zukumi/model';
import type { CommentBody, PersonRef } from '@zukumi/model/service';
import { useLocks } from '~/api/use-locks';
import { showNotice } from '~/notice/notices';
import { copyWhenReady } from '~/sharing/clipboard';
import { useAttempt } from '~/workshop/use-attempt';
import { useExplanations, type ChosenThreads, type Explanations } from './chosen-threads';
import { commentPath } from './thread-link';
import type { CommentedBoard, Opened, OpenedThread } from './opened-thread';
import type { Comments } from './use-comments';
import { newKey, type Drafts } from './use-drafts';
import type { Mentionable } from './use-mentionable';

export interface ChangePorts {
  readonly comments: Comments;
  readonly drafts: Drafts;
  readonly thread: OpenedThread;
  placeFor: CommentedBoard['placeFor'];
}

export interface CommentChanges {
  /** Whether a reply, a change or a new comment with this key of its draft is on its way. */
  isSending: (key: string) => boolean;
  send: (body: CommentBody) => Promise<void>;
  edit: (comment: Id, body: CommentBody) => Promise<void>;
  invite: (person: PersonRef) => Promise<void>;
}

/** Sends what the person has written. Every text stays a draft until the server has it. */
export function useCommentChanges(
  { comments, drafts, thread: { opened, openedThread, draftKey }, placeFor }: ChangePorts,
  mentionable: Mentionable,
): CommentChanges {
  const text = useText();
  const explanations = useExplanations();
  const { isLocked, attempt } = useLockedAttempt();

  /** Whoever has gone on writing meanwhile keeps that. */
  async function sendDraft(key: string, isSent: () => Promise<boolean>): Promise<void> {
    const sent = drafts.all.value.get(key);
    if ((await isSent()) && drafts.all.value.get(key) === sent) drafts.keep(key, null);
  }

  function sendFirst(begun: Extract<Opened, { type: 'new' }>, body: CommentBody): Promise<boolean> {
    const place = placeFor(begun.anchor);
    const gone = text(place.type === 'object' ? 'comments.placeGone' : 'problem.not_found');
    const start = async (): Promise<void> => {
      const thread = await comments.start(place, body);
      // Meanwhile the person may have opened something else.
      if (opened.value === begun) opened.value = { type: 'thread', thread };
    };
    return attempt(newKey, start, explanations(gone));
  }

  return {
    isSending: isLocked,
    send: async (body) => {
      const { value } = opened;
      if (value === null) return;
      await sendDraft(draftKey.value, () =>
        value.type === 'thread'
          ? attempt(value.thread, () => comments.reply(value.thread, body), explanations())
          : sendFirst(value, body),
      );
    },
    edit: async (comment, body) => {
      const thread = openedThread.value?.id;
      if (thread === undefined) return;
      const change = (): Promise<void> => comments.edit(thread, comment, body);
      await sendDraft(comment, () => attempt(comment, change, explanations()));
    },
    invite: async (person) => {
      await attempt(person.id, () => mentionable.invite(person), {
        forbidden: text('comments.excluded'),
        rate_limited: text('comments.tooManyInvited'),
      });
    },
  };
}

/** One request at a time for each key. */
function useLockedAttempt(): {
  isLocked: (key: string) => boolean;
  /** Answers whether it worked. */
  attempt: (key: string, action: () => Promise<void>, words: Explanations) => Promise<boolean>;
} {
  const { isLocked, lock } = useLocks();
  const { attemptBeside } = useAttempt();
  return {
    isLocked: (key) => isLocked(key),
    attempt: async (key, action, words) => {
      const letGo = lock(key);
      if (letGo === null) return false;
      try {
        return await attemptBeside(action, words);
      } finally {
        letGo();
      }
    },
  };
}

export interface CommentActions {
  remove: (comment: Id, thread?: Id) => Promise<void>;
  resolve: (isResolved: boolean) => Promise<void>;
  copyLink: () => Promise<void>;
}

/** What the person does with comments that are there already. Everything can be taken back. */
export function useCommentActions(
  board: Id,
  chosen: ChosenThreads,
  { opened, openedThread, close }: OpenedThread,
): CommentActions {
  const text = useText();

  return {
    remove: async (comment, thread = openedThread.value?.id) => {
      if (thread === undefined) return;
      if (!(await chosen.remove(comment, { thread, isRemoved: true }))) return;
      showNotice({
        text: text('comments.deleted'),
        action: {
          label: text('common.undo'),
          run: () => void chosen.remove(comment, { thread, isRemoved: false }),
        },
        // There is no other way to bring a comment back.
        stays: true,
      });
    },
    resolve: async (isResolved) => {
      const thread = openedThread.value?.id;
      if (thread === undefined) return;
      if (isResolved) close();
      const isDone = await chosen.resolve(thread, isResolved);
      // The card comes back, unless something else is open by now.
      if (!isDone && isResolved) opened.value ??= { type: 'thread', thread };
      if (!isDone || !isResolved) return;
      showNotice({
        text: text('comments.done'),
        action: { label: text('common.undo'), run: () => void chosen.resolve(thread, false) },
      });
    },
    copyLink: async () => {
      const thread = openedThread.value?.id;
      if (thread === undefined) return;
      const address = new URL(commentPath(board, thread), globalThis.location.origin).href;
      const isCopied = await copyWhenReady(Promise.resolve(address));
      showNotice({
        text: isCopied ? text('comments.linkCopied') : text('comments.linkShown', { address }),
        // To be copied by hand.
        stays: !isCopied,
        topic: 'address',
      });
    },
  };
}
