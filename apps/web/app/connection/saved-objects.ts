import type { Id } from '@zukumi/model';
import { shallowRef } from 'vue';
import { ApiError } from '../api/request';
import type { BoardSession } from './board-session';
import type { SessionState } from './session-contract';

interface OpenBoard extends Pick<BoardSession, 'isUnsaved'> {
  readonly state: {
    readonly connection: Pick<SessionState['connection'], 'type'>;
    readonly status: SessionState['status'];
  };
  readonly view: { get: (id: Id) => unknown };
}

/**
 * What to do without a connection. What only adds something of the person waits for it. What changes
 * the board for others fails at once, because later nobody would expect it any more.
 */
type WhileOffline = 'waits' | 'fails';

interface HeldRequest {
  /** `null` for everything the person has changed. */
  readonly object: Id | null;
  readonly whileOffline: WhileOffline;
  readonly go: () => void;
  readonly fail: (error: ApiError) => void;
}

/** Longer than this, people ask themselves what happens. */
const patienceMs = 1_000;

let board: OpenBoard | null = null;
let held: readonly HeldRequest[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/** Whether a request has been waiting for so long that the person should know why. */
export const isHoldingBack = shallowRef(false);

/**
 * Has to come before every request that names an object of the open board. New objects take another
 * way to the server, and it refuses whatever overtakes them.
 */
export function whenSaved(object: Id, whileOffline: WhileOffline): Promise<void> {
  return hold(object, whileOffline);
}

/** Has to come before every request that makes something out of the whole board. */
export function whenAllSaved(): Promise<void> {
  return hold(null, 'fails');
}

async function hold(object: Id | null, whileOffline: WhileOffline): Promise<void> {
  if (board === null || isSaved(board, object)) return;
  await new Promise<void>((go, fail) => {
    held = [...held, { object, whileOffline, go, fail }];
    timer ??= setTimeout(() => {
      isHoldingBack.value = true;
    }, patienceMs);
    savingChanged();
  });
}

/**
 * Names the open board, or none. What waits for a board that closes is given up. Whoever wanted to make
 * something out of all of it learns that, because it matters after leaving the board as well.
 */
export function followSaving(opened: OpenBoard | null): void {
  board = opened;
  if (opened === null) {
    const givenUp = held.filter(({ object }) => object === null);
    held = [];
    for (const { fail } of givenUp) fail(new ApiError('board_closed'));
  }
  savingChanged();
}

/** Has to be called whenever something has been saved, or the connection has changed. */
export function savingChanged(): void {
  const before = held;
  held = before.filter((request) => !isSettled(request));
  if (held.length > 0) return;
  clearTimeout(timer);
  timer = undefined;
  isHoldingBack.value = false;
}

function isSettled({ object, whileOffline, go, fail }: HeldRequest): boolean {
  if (board === null) return false;
  if (isSaved(board, object)) {
    // Refused or deleted meanwhile.
    const isGone = object !== null && board.view.get(object) === undefined;
    if (isGone) fail(new ApiError('not_found'));
    else go();
    return true;
  }
  if (whileOffline === 'waits' || board.state.connection.type === 'live') return false;
  fail(new ApiError('offline'));
  return true;
}

function isSaved(opened: OpenBoard, object: Id | null): boolean {
  return object === null ? opened.state.status === 'saved' : !opened.isUnsaved(object);
}
