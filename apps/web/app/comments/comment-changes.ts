import type { Id } from '@zukumi/model';
import { onScopeDispose } from 'vue';
import type { CommentBody, PersonRef } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import { useLocks } from '~/api/use-locks';
import { showNotice } from '~/notice/notices';
import { copyWhenReady } from '~/sharing/clipboard';
import { useAttempt } from '~/workshop/use-attempt';
import { useExplanations, type ChosenThreads, type Explanations } from './chosen-threads';
import { commentPath } from './thread-link';
import { emptyDraft } from './comment-draft';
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
  const { sendDraft, startedAs } = useDraftSending(drafts, { opened });
  const change = changeWith(comments, drafts);

  function sendFirst(begun: Extract<Opened, { type: 'new' }>, body: CommentBody): Promise<boolean> {
    const place = placeFor(begun.anchor);
    const gone = text(place.type === 'object' ? 'comments.placeGone' : 'problem.not_found');
    const start = async (): Promise<void> => {
      const thread = await comments.start(place, body, drafts.attempt(newKey, [place, body]));
      // Meanwhile the person may have opened something else.
      if (opened.value !== begun) return;
      opened.value = { type: 'thread', thread };
      startedAs(begun, thread);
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
          ? attempt(
              value.thread,
              () => comments.reply(value.thread, body, drafts.attempt(value.thread, body)),
              explanations(),
            )
          : sendFirst(value, body),
      );
    },
    edit: async (comment, body) => {
      const thread = openedThread.value?.id;
      if (thread === undefined) return;
      const words = { ...explanations(), version_mismatch: text('comments.changedElsewhere') };
      await attempt(comment, () => change(thread, comment, body), words);
    },
    invite: async (person) => {
      await attempt(person.id, () => mentionable.invite(person), {
        forbidden: text('comments.excluded'),
        rate_limited: text('comments.tooManyInvited'),
      });
    },
  };
}

/** Fails if the comment has been changed elsewhere since the person began. */
function changeWith(
  { threads, edit }: Pick<Comments, 'threads' | 'edit'>,
  drafts: Drafts,
): (thread: Id, comment: Id, body: CommentBody) => Promise<void> {
  /** Whoever saves again after the warning means it. */
  function goOnFromLatest(thread: Id, comment: Id): void {
    const { body } = threads.value?.get(thread)?.comments.find(({ id }) => id === comment) ?? {};
    const draft = drafts.all.value.get(comment);
    if (draft === undefined || body === undefined || body === null) return;
    drafts.keep(comment, { ...draft, from: body });
  }

  return async (thread, comment, body) => {
    const sent = drafts.all.value.get(comment) ?? emptyDraft;
    const { from } = sent;
    try {
      await edit(thread, comment, { body, ...(from !== undefined && { from }) });
    } catch (error) {
      if (failureCode(error) === 'version_mismatch') goOnFromLatest(thread, comment);
      throw error;
    }
    // A change of a comment is always its whole text.
    drafts.settle(comment, sent, null);
    const goesOn = drafts.all.value.get(comment);
    if (goesOn !== undefined) drafts.keep(comment, { ...goesOn, from: body });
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
  const offerUndo = useUndo(chosen);

  return {
    remove: async (comment, thread = openedThread.value?.id) => {
      if (thread === undefined) return;
      if (await chosen.remove(comment, { thread, isRemoved: true })) offerUndo(comment, thread);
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

/** Offers to bring a removed comment back, and offers it again if that fails. */
function useUndo(chosen: ChosenThreads): (comment: Id, thread: Id) => void {
  const text = useText();
  let hasLeft = false;
  onScopeDispose(() => {
    hasLeft = true;
  }, true);

  function offerUndo(comment: Id, thread: Id): void {
    showNotice({
      text: text('comments.deleted'),
      action: {
        label: text('common.undo'),
        run: () => void restore(comment, thread),
      },
      // There is no other way to bring a comment back.
      stays: true,
      about: comment,
    });
  }

  async function restore(comment: Id, thread: Id): Promise<void> {
    const isBack = await chosen.remove(comment, { thread, isRemoved: false });
    if (!isBack && !hasLeft) offerUndo(comment, thread);
  }

  return offerUndo;
}

interface DraftSending {
  sendDraft: (key: string, isSent: () => Promise<boolean>) => Promise<void>;
  /** The thread has opened in the place of the new comment. */
  startedAs: (begun: Opened, thread: Id) => void;
}

/** Empties the field of what the server has, and leaves what was typed meanwhile. */
function useDraftSending(drafts: Drafts, { opened }: Pick<OpenedThread, 'opened'>): DraftSending {
  const started = new WeakMap<Opened, Id>();
  return {
    sendDraft: async (key, isSent) => {
      const sent = drafts.all.value.get(key) ?? emptyDraft;
      const begun = opened.value;
      if (!(await isSent())) return;
      // All new comments share one field. Outside of its card, the text belongs to the next one.
      const next = begun?.type === 'new' ? (started.get(begun) ?? null) : key;
      drafts.settle(key, sent, next);
    },
    startedAs: (begun, thread) => {
      started.set(begun, thread);
    },
  };
}
