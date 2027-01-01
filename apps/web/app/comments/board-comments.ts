import type { Pin } from '@zukumi/engine';
import { can, type Id, type Right } from '@zukumi/model';
import type { PersonRef, Thread } from '@zukumi/model/service';
import type { SessionState } from '~/connection/session-contract';
import { showNotice } from '~/notice/notices';
import { presentPersons } from '~/people/present';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import { useChosenThreads } from './chosen-threads';
import {
  useCommentActions,
  useCommentChanges,
  type CommentActions,
  type CommentChanges,
} from './comment-changes';
import { useCommentLoading, type CommentLoading } from './comment-loading';
import { draftsInTab } from './draft-storage';
import {
  useCommentLink,
  useOpenedThread,
  useRescue,
  type CommentedBoard,
  type OpenedThread,
} from './opened-thread';
import { usePins } from './pins';
import type { ReadUntil, ThreadFilter } from './threads';
import { isUnread } from './thread-list';
import { useComments, type Comments } from './use-comments';
import { useDrafts, type Drafts } from './use-drafts';
import { useMentionable, type Mentionable } from './use-mentionable';

export type { CommentedBoard } from './opened-thread';

/** What the comments need from the page. */
export interface CommentPorts {
  readonly session: Readonly<Ref<Pick<SessionState, 'connection' | 'people'> | null>>;
  readonly right: Readonly<Ref<Right>>;
  readonly handle: Readonly<Ref<CommentedBoard | null>>;
  /** While nothing on the board names a person. */
  readonly isIncognito: Readonly<Ref<boolean>>;
}

export interface BoardComments
  extends OpenedThread, CommentChanges, CommentActions, CommentLoading {
  readonly pins: Readonly<Ref<readonly Pin[]>>;
  readonly mayComment: Readonly<Ref<boolean>>;
  readonly threads: Readonly<Ref<ReadonlyMap<Id, Thread> | null>>;
  readonly people: Comments['people'];
  readonly readUntil: Readonly<Ref<ReadUntil>>;
  readonly unread: Readonly<Ref<number>>;
  readonly own: Readonly<Ref<Id>>;
  nameOf: (person: Id) => string;
  readonly filter: Ref<ThreadFilter>;
  /** Also in cards that are closed. It only exists in this tab. */
  readonly hasUnsent: Readonly<Ref<boolean>>;
  readonly changes: Drafts['all'];
  readonly keepChange: Drafts['keep'];
  readonly mentionable: Mentionable;
}

/** Joins the comments with the open board: pins, the open thread, the list and links. */
export function useBoardComments(board: Id, ports: CommentPorts): BoardComments {
  const { right, handle, isIncognito } = ports;
  const own = computed(() => currentMe.value?.person.id ?? '');
  const comments = useComments(board, () => own.value);
  const { people, readUntil } = comments;
  const chosen = useChosenThreads(comments);
  const { threads } = chosen;
  const mentionable = useMentionable(board, {
    own: () => own.value,
    mayInvite: () => can(right.value, 'manage_access'),
    present: () => presentPersons(ports.session.value?.people ?? [], own.value),
  });
  const drafts = useDraftsInTab(own.value, board);
  /** Also before anything is loaded, so that no button moves away under the pointer. */
  const mayComment = computed(() => can(right.value, 'comment'));
  const isOpening = (): void => void mentionable.load();
  const thread = useOpenedThread({ threads, drafts, handle, mayComment, isOpening });
  const nameOf = useNames(people, isIncognito);
  const placeFor: CommentedBoard['placeFor'] = (place) => handle.value?.placeFor(place) ?? place;
  const loading = useCommentLoading(comments, ports.session);
  useRescue(comments, drafts, thread.opened, placeFor);
  useReading(comments, thread.openedThread);
  useCommentLink(threads, comments.isComplete, thread.open);

  return {
    ...thread,
    ...useCommentChanges({ comments, drafts, thread, placeFor }, mentionable),
    ...useCommentActions(board, chosen, thread),
    pins: usePins({ ...thread, threads, readUntil, isIncognito, own, nameOf }),
    mayComment,
    ...loading,
    threads,
    people: computed(() => (isIncognito.value ? new Map<Id, PersonRef>() : people.value)),
    readUntil,
    unread: computed(
      () =>
        [...(threads.value?.values() ?? [])].filter((each) =>
          isUnread(each, own.value, readUntil.value),
        ).length,
    ),
    own,
    nameOf,
    filter: shallowRef<ThreadFilter>('open'),
    hasUnsent: computed(() =>
      [...drafts.all.value.values()].some((kept) => kept.text.trim() !== ''),
    ),
    changes: drafts.all,
    keepChange: drafts.keep,
    mentionable,
  };
}

function useDraftsInTab(person: Id, board: Id): Drafts {
  const text = useText();
  return useDrafts(draftsInTab(person, board), () => {
    showNotice({ text: text('comments.notKept'), stays: true });
  });
}

function useNames(
  people: Comments['people'],
  isIncognito: CommentPorts['isIncognito'],
): (person: Id) => string {
  const text = useText();
  const personName = usePersonName();
  return (person) => {
    if (isIncognito.value) return text('comments.nameHidden');
    const me = currentMe.value?.person;
    const known = person === me?.id ? me : people.value.get(person);
    return known === undefined ? text('comments.former') : personName(known);
  };
}

/** Whoever has the thread in front of them reads what arrives. */
function useReading(
  { markAsRead }: Pick<Comments, 'markAsRead'>,
  openedThread: OpenedThread['openedThread'],
): void {
  watch(openedThread, (thread) => {
    if (thread === null) return;
    // The next visit shows it as new once more, nothing else is lost.
    markAsRead(thread.id).catch(() => undefined);
  });
}
