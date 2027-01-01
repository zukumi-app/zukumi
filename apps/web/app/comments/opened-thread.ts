import type { Id } from '@zukumi/model';
import type { Thread, ThreadAnchor } from '@zukumi/model/service';
import { showNotice } from '~/notice/notices';
import { emptyDraft, type CommentDraft } from './comment-draft';
import { linkedComment } from './comment-link';
import { threadWith } from './thread-link';
import type { Comments } from './use-comments';
import { newKey, type Drafts } from './use-drafts';

/** What the comments need from the open board. */
export interface CommentedBoard {
  /** Brings a place into view, if it is not there already. */
  reveal: (anchor: ThreadAnchor) => void;
  /** The same place, or the middle of the view if the object is gone. */
  placeFor: (anchor: ThreadAnchor) => ThreadAnchor;
}

export type Opened =
  | { readonly type: 'thread'; readonly thread: Id }
  | { readonly type: 'new'; readonly anchor: ThreadAnchor };

export interface OpenedThreadPorts {
  readonly threads: Readonly<Ref<ReadonlyMap<Id, Thread> | null>>;
  readonly drafts: Drafts;
  readonly handle: Readonly<Ref<CommentedBoard | null>>;
  readonly mayComment: Readonly<Ref<boolean>>;
  /** Something has been opened in which others can be mentioned. */
  isOpening: () => void;
}

export interface OpenedThread {
  readonly opened: Ref<Opened | null>;
  readonly openedThread: Readonly<Ref<Thread | null>>;
  readonly anchor: Readonly<Ref<ThreadAnchor | null>>;
  readonly draftKey: Readonly<Ref<string>>;
  readonly draft: Ref<CommentDraft>;
  open: (thread: Id) => void;
  begin: (place: ThreadAnchor) => void;
  close: () => void;
  press: (pin: Id) => void;
}

/** The thread in front of the person, or the comment they are about to begin. */
export function useOpenedThread(ports: OpenedThreadPorts): OpenedThread {
  const { threads, drafts, handle, mayComment, isOpening } = ports;
  const opened = shallowRef<Opened | null>(null);
  const openedThread = computed(() => {
    const { value } = opened;
    return value?.type === 'thread' ? (threads.value?.get(value.thread) ?? null) : null;
  });
  const draftKey = computed(() => (opened.value?.type === 'thread' ? opened.value.thread : newKey));

  function open(thread: Id): void {
    opened.value = { type: 'thread', thread };
    const place = openedThread.value?.anchor;
    if (place !== undefined) handle.value?.reveal(place);
    isOpening();
  }

  function close(): void {
    opened.value = null;
  }

  return {
    opened,
    openedThread,
    anchor: computed(() =>
      opened.value?.type === 'new' ? opened.value.anchor : (openedThread.value?.anchor ?? null),
    ),
    draftKey,
    draft: computed({
      get: () => drafts.all.value.get(draftKey.value) ?? emptyDraft,
      set: (changed) => {
        drafts.keep(draftKey.value, changed.text === '' ? null : changed);
      },
    }),
    open,
    begin: (place) => {
      if (!mayComment.value) return;
      opened.value = { type: 'new', anchor: place };
      isOpening();
    },
    close,
    press: (pin) => {
      if (pin === newKey || openedThread.value?.id === pin) close();
      else open(pin);
    },
  };
}

/** Deleted by somebody, or its object is gone. What the person was writing there must not be lost. */
export function useRescue(
  { threads, isComplete }: Pick<Comments, 'threads' | 'isComplete'>,
  drafts: Drafts,
  opened: OpenedThread['opened'],
  placeFor: CommentedBoard['placeFor'],
): void {
  const text = useText();
  const beginAt = (place: ThreadAnchor | undefined): Opened | null =>
    place === undefined ? null : { type: 'new', anchor: placeFor(place) };
  watch(
    threads,
    (now, before) => {
      if (now === null || !isComplete.value) return;
      const isRescued = drafts.rescue(now);
      if (isRescued) showNotice({ text: text('comments.rescued') });
      const { value } = opened;
      if (value?.type !== 'thread' || now.has(value.thread)) return;
      opened.value = isRescued ? beginAt(before?.get(value.thread)?.anchor) : null;
    },
    { flush: 'sync' },
  );
}

/** A link to a comment opens its thread as soon as the comments are there. */
export function useCommentLink(
  threads: OpenedThreadPorts['threads'],
  isComplete: Comments['isComplete'],
  open: OpenedThread['open'],
): void {
  const text = useText();
  const route = useRoute();
  watch(
    () => [route.hash, isComplete.value] as const,
    ([hash, isReady]) => {
      const linked = linkedComment(hash);
      if (linked === null || !isReady) return;
      const thread = threadWith(threads.value ?? new Map(), linked);
      if (thread !== null) open(thread);
      else showNotice({ text: text('comments.gone') });
      // The same link has to work again.
      void navigateTo({ hash: '' }, { replace: true });
    },
  );
}
