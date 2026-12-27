import type { Pin } from '@zukumi/engine';
import {
  can,
  type CommentBody,
  type Id,
  type PersonRef,
  type PresentPerson,
  type Right,
  type ThreadAnchor,
} from '@zukumi/model';
import type { SessionState, TalkMessage } from '~/connection/board-session';
import { showNotice } from '~/notice/notices';
import { presentPersons } from '~/people/present';
import { usePersonName } from '~/people/use-person-name';
import { setUnread } from '~/notifications/unread';
import { currentMe } from '~/session/session';
import { copyWhenReady } from '~/sharing/clipboard';
import { useAttempt } from '~/workshop/use-attempt';
import { emptyDraft } from './comment-draft';
import { commentPath, linkedComment, threadWith } from './comment-link';
import { draftsInTab } from './draft-storage';
import { isUnread, writtenIn, type ThreadFilter } from './threads';
import { useComments } from './use-comments';
import { newKey, useDrafts } from './use-drafts';
import { useMentionable } from './use-mentionable';

/** What the comments need from the open board. */
export interface CommentedBoard {
  /** Brings a place into view, if it is not there already. */
  reveal(anchor: ThreadAnchor): void;
  /** The same place, or the middle of the view if the object is gone. */
  placeFor(anchor: ThreadAnchor): ThreadAnchor;
}

const secondAttempt = 2_000;

type Opened =
  | { readonly type: 'thread'; readonly thread: Id }
  | { readonly type: 'new'; readonly anchor: ThreadAnchor };

/** Joins the comments with the open board: pins, the open thread, the list and links. */
export function useBoardComments(
  board: Id,
  session: Readonly<Ref<SessionState | null>>,
  right: Readonly<Ref<Right>>,
  handle: Readonly<Ref<CommentedBoard | null>>,
  /** While nothing on the board names a person. */
  isIncognito: Readonly<Ref<boolean>>,
) {
  const text = useText();
  const problemText = useProblemText();
  const personName = usePersonName();
  const route = useRoute();
  const { isBusy, attempt, attemptBeside } = useAttempt();

  const own = computed(() => currentMe.value?.person.id ?? '');
  const present = computed((): readonly PresentPerson[] => session.value?.people ?? []);
  const comments = useComments(board, () => own.value);
  const { threads, people, readUntil } = comments;
  const mentionable = useMentionable(board, {
    own: () => own.value,
    mayInvite: () => can(right.value, 'manage_access'),
    present: () => presentPersons(present.value, own.value),
  });

  const opened = shallowRef<Opened | null>(null);
  const filter = shallowRef<ThreadFilter>('open');
  const drafts = useDrafts(draftsInTab(own.value, board));

  /** Also in cards that are closed. It only exists in this tab. */
  const hasUnsent = computed(() =>
    [...drafts.all.value.values()].some((kept) => kept.text.trim() !== ''),
  );

  const isLoaded = computed(() => threads.value !== null);
  /** Also before anything is loaded, so that no button moves away under the pointer. */
  const mayComment = computed(() => can(right.value, 'comment'));
  const unread = computed(
    () =>
      [...(threads.value?.values() ?? [])].filter((thread) =>
        isUnread(thread, own.value, readUntil.value),
      ).length,
  );
  const openedThread = computed(() => {
    const { value } = opened;
    return value?.type === 'thread' ? (threads.value?.get(value.thread) ?? null) : null;
  });
  const anchor = computed(() =>
    opened.value?.type === 'new' ? opened.value.anchor : (openedThread.value?.anchor ?? null),
  );
  const draftKey = computed(() => (opened.value?.type === 'thread' ? opened.value.thread : newKey));
  const draft = computed({
    get: () => drafts.all.value.get(draftKey.value) ?? emptyDraft,
    set: (changed) => {
      drafts.keep(draftKey.value, changed.text === '' ? null : changed);
    },
  });

  function nameOf(person: Id): string {
    if (isIncognito.value) return text('comments.nameHidden');
    const me = currentMe.value?.person;
    const known = person === me?.id ? me : people.value.get(person);
    return known === undefined ? text('comments.former') : personName(known);
  }

  /** What is resolved is out of the way, unless somebody looks at it. */
  const pins = computed<Pin[]>(() => {
    const areShown = currentMe.value?.preferences.showComments ?? true;
    const shown = [...(threads.value?.values() ?? [])].filter(
      ({ id, isResolved }) => !isResolved || id === openedThread.value?.id,
    );
    const pinned = shown.flatMap((thread): Pin[] => {
      const written = writtenIn(thread);
      const [first] = written;
      if (first === undefined) return [];
      const isNew = isUnread(thread, own.value, readUntil.value);
      const count = written.length;
      const label = isIncognito.value
        ? text('comments.pinUnnamed', { count })
        : text(isNew ? 'comments.pinUnread' : 'comments.pin', {
            count,
            name: nameOf(first.author),
          });
      return [
        {
          id: thread.id,
          anchor: thread.anchor,
          label,
          sign: String(written.length),
          isUnread: isNew,
          isOpen: thread.id === openedThread.value?.id,
        },
      ];
    });
    // The one in front of the person stays, because its card points at it.
    const known = areShown ? pinned : pinned.filter(({ isOpen }) => isOpen);
    if (opened.value?.type !== 'new') return known;
    const waiting = { sign: '+', isUnread: false, isOpen: true };
    return [
      ...known,
      { id: newKey, anchor: opened.value.anchor, label: text('comments.new'), ...waiting },
    ];
  });

  // Loading. Whoever loads after the first message of a connection misses no change.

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
      await new Promise((resolve) => setTimeout(resolve, secondAttempt));
      await comments.load();
    });
  }

  function receive(message: TalkMessage): void {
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
  }

  // Opening and closing

  function open(thread: Id): void {
    opened.value = { type: 'thread', thread };
    const place = openedThread.value?.anchor;
    if (place !== undefined) handle.value?.reveal(place);
    void mentionable.load();
  }

  function begin(place: ThreadAnchor): void {
    if (!mayComment.value) return;
    opened.value = { type: 'new', anchor: place };
    void mentionable.load();
  }

  function close(): void {
    opened.value = null;
  }

  function press(pin: Id): void {
    if (pin === newKey || openedThread.value?.id === pin) close();
    else open(pin);
  }

  // Deleted by somebody, or its object is gone. What the person was writing there must not be lost.
  watch(
    threads,
    (now, before) => {
      if (now === null) return;
      const isRescued = drafts.rescue(now);
      if (isRescued) showNotice({ text: text('comments.rescued') });
      const { value } = opened;
      if (value?.type !== 'thread' || now.has(value.thread)) return;
      const place = before?.get(value.thread)?.anchor;
      opened.value =
        isRescued && place !== undefined ? { type: 'new', anchor: placeOf(place) } : null;
    },
    { flush: 'sync' },
  );

  // Whoever has the thread in front of them reads what arrives.
  watch(openedThread, (thread) => {
    if (thread === null) return;
    // The next visit shows it as new once more, nothing else is lost.
    comments.markAsRead(thread.id).catch(() => undefined);
  });

  watch(
    () => [route.hash, isLoaded.value] as const,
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

  // Changes

  const placeOf = (place: ThreadAnchor) => handle.value?.placeFor(place) ?? place;

  const special = (gone = text('comments.gone')) => ({
    not_found: gone,
    invalid_request: text('comments.notReachable'),
    quota_exceeded: text('comments.full'),
    round_running: text('comments.paused'),
  });

  async function send(body: CommentBody): Promise<void> {
    const { value } = opened;
    const key = draftKey.value;
    const sent = drafts.all.value.get(key);
    if (value === null) return;
    const isSent = await (value.type === 'thread'
      ? attempt(() => comments.reply(value.thread, body), special())
      : sendFirst(value, body));
    // Whoever has gone on writing meanwhile keeps that.
    if (isSent && drafts.all.value.get(key) === sent) drafts.keep(key, null);
  }

  function sendFirst(begun: Extract<Opened, { type: 'new' }>, body: CommentBody): Promise<boolean> {
    const place = placeOf(begun.anchor);
    const gone = text(place.type === 'object' ? 'comments.placeGone' : 'problem.not_found');
    return attempt(async () => {
      const thread = await comments.start(place, body);
      // Meanwhile the person may have opened something else.
      if (opened.value === begun) opened.value = { type: 'thread', thread };
    }, special(gone));
  }

  async function edit(comment: Id, body: CommentBody): Promise<void> {
    const thread = openedThread.value?.id;
    const sent = drafts.all.value.get(comment);
    if (thread === undefined) return;
    const isSaved = await attempt(() => comments.edit(thread, comment, body), special());
    if (isSaved && drafts.all.value.get(comment) === sent) drafts.keep(comment, null);
  }

  async function remove(comment: Id, thread = openedThread.value?.id): Promise<void> {
    if (thread === undefined) return;
    if (!(await attempt(() => comments.remove(thread, comment), special()))) return;
    showNotice({
      text: text('comments.deleted'),
      action: {
        label: text('common.undo'),
        run: () => void attemptBeside(() => comments.restore(thread, comment), special()),
      },
      // There is no other way to bring a comment back.
      stays: true,
    });
  }

  async function resolve(isResolved: boolean): Promise<void> {
    const thread = openedThread.value?.id;
    if (thread === undefined) return;
    if (!(await attempt(() => comments.resolve(thread, isResolved), special()))) return;
    if (!isResolved) return;
    close();
    showNotice({
      text: text('comments.done'),
      action: {
        label: text('common.undo'),
        run: () => void attemptBeside(() => comments.resolve(thread, false), special()),
      },
    });
  }

  async function copyLink(): Promise<void> {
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
  }

  async function invite(person: PersonRef): Promise<void> {
    await attempt(() => mentionable.invite(person), {
      forbidden: text('comments.excluded'),
      rate_limited: text('comments.tooManyInvited'),
    });
  }

  return {
    // For the board
    pins,
    anchor,
    mayComment,
    receive,
    begin,
    press,
    // For the list
    threads,
    people: computed(() => (isIncognito.value ? new Map<Id, PersonRef>() : people.value)),
    readUntil,
    unread,
    own,
    nameOf,
    filter,
    open,
    // For the open thread
    opened,
    openedThread,
    draft,
    draftKey,
    hasUnsent,
    changes: drafts.all,
    keepChange: drafts.keep,
    mentionable,
    isBusy,
    close,
    send,
    edit,
    remove,
    resolve,
    copyLink,
    invite,
  };
}

export type BoardComments = ReturnType<typeof useBoardComments>;
