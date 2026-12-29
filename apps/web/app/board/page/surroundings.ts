import type { BoardDetails, ClosedBoard } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import { leaveCarried } from '~/first-sentence/carried';
import { listenForEarlyKeys, type EarlyKeys } from '~/keyboard/early-keys';
import { isFree } from '~/keyboard/free-focus';
import { isMac } from '~/keyboard/platform';
import type { ExportPurpose } from '~/exporting/choices';
import { isLinkGuest } from '~/joining/link-guest';
import type { SessionState } from '~/connection/session-contract';
import { dismissTopic } from '~/notice/notices';
import { useAttempt } from '~/workshop/use-attempt';

export interface PageBasePart {
  readonly id: string;
  readonly text: ReturnType<typeof useText>;
  readonly route: ReturnType<typeof useRoute>;
  readonly problemText: ReturnType<typeof useProblemText>;
}

/** What words and habits of the page the parts need. */
export function usePageBase(): PageBasePart {
  const route = useRoute();
  const text = useText();
  const problemText = useProblemText();
  const id = String(route.params['id']);

  return { id, text, route, problemText };
}

export interface PageOpenedPart {
  readonly board: ShallowRef<BoardDetails | null>;
  readonly problem: ShallowRef<unknown>;
  readonly session: ShallowRef<SessionState | null>;
  readonly exporting: ShallowRef<ExportPurpose | null>;
  readonly isHelpOpen: ShallowRef<boolean>;
  readonly areSettingsOpen: ShallowRef<boolean>;
  readonly isSharing: ShallowRef<boolean>;
  readonly isClosing: ShallowRef<boolean>;
  readonly closed: ShallowRef<ClosedBoard | null>;
  readonly isUnsavedOpen: ShallowRef<boolean>;
  readonly earlyKeys: EarlyKeys;
  readonly ending: ReturnType<typeof useAttempt>;
}

/** The board, and what stands in its way. */
export function usePageOpened(): PageOpenedPart {
  const board = shallowRef<BoardDetails | null>(null);

  /** The administration has to give a reason first. */
  const closed = shallowRef<ClosedBoard | null>(null);
  const session = shallowRef<SessionState | null>(null);
  const problem = shallowRef<unknown>(null);
  const earlyKeys = listenForEarlyKeys({
    isMac,
    isFree: () => problem.value === null && closed.value === null && isFree(document.activeElement),
  });

  watch([problem, closed], earlyKeys.clear);
  onBeforeUnmount(earlyKeys.close);
  watch([problem, closed], leaveCarried);
  onBeforeUnmount(leaveCarried);
  const isSharing = shallowRef(false);
  const areSettingsOpen = shallowRef(false);
  const isUnsavedOpen = shallowRef(false);
  const isHelpOpen = shallowRef(false);
  const exporting = shallowRef<ExportPurpose | null>(null);
  const isClosing = shallowRef(false);
  const ending = useAttempt();

  return {
    board,
    problem,
    session,
    exporting,
    isHelpOpen,
    areSettingsOpen,
    isSharing,
    isClosing,
    closed,
    isUnsavedOpen,
    earlyKeys,
    ending,
  };
}

export interface PageAccessPart {
  readonly right: ComputedRef<'view' | 'comment' | 'none' | 'edit' | 'full'>;
  readonly isVisit: ComputedRef<boolean>;
  readonly hasLostAccess: ComputedRef<boolean>;
  readonly isMissing: ComputedRef<boolean>;
}

interface AccessSurroundings {
  readonly opened: Pick<PageOpenedPart, 'board' | 'problem' | 'session'>;
}

/** What the person may do on the board. */
export function usePageAccess(core: AccessSurroundings): PageAccessPart {
  /**
   * The board was there a moment ago, so the access has ended while it opened. Guests only get here
   * with access, so they need not have seen it.
   */
  const hasLostAccess = computed(() => {
    if (core.opened.problem.value === null) return false;
    if (core.opened.board.value === null && !isLinkGuest.value) return false;
    const code = failureCode(core.opened.problem.value);
    // The session of a guest ends together with the access.
    return code === 'not_found' || (code === 'signed_out' && isLinkGuest.value);
  });

  watch(hasLostAccess, (isLost) => {
    // The session of a guest is over as well, and the end says more than the warning before it.
    if (isLost && isLinkGuest.value) dismissTopic('session');
  });

  /** Missing or without access. The server does not say which. */
  const isMissing = computed(() => failureCode(core.opened.problem.value) === 'not_found');
  const right = computed(
    () => core.opened.session.value?.right ?? core.opened.board.value?.right ?? 'none',
  );

  /** The administration has given a reason and may only look and edit. */
  const isVisit = computed(() => core.opened.board.value?.isVisit === true);

  return { right, isVisit, hasLostAccess, isMissing };
}
