import type { BoardDocument, Id, Right, Unreadable } from '@zukumi/model';
import { failureCode } from '../api/request';
import { loadBoard, loadMe } from '../api/routes';
import { loadEngineParts } from '../board/engine-parts';
import { BoardSession } from './board-session';
import type { SessionEvents } from './session-contract';
import { openBrowserQueue } from './browser-queue';
import type { FinalReason, OpenSocket } from './live-connection';
import type { AskAgain } from '../loading/retry';
import type { ServerClock } from '../workshop/server-clock';
import { openBrowserHiddenNotes } from '../rounds/browser-hidden-notes';
import { noHiddenStorage } from '../rounds/hidden-storage';
import { noStorage } from './queue-storage';
import { TabHistory, type HistoryStore } from './tab-history';

export interface BoardAddress {
  readonly board: Id;
  readonly person: Id;
  readonly right: Right;
  readonly clock: Pick<ServerClock, 'at'>;
  readonly loadDocument: () => Promise<BoardDocument & Unreadable>;
  /** Tells the person that a part of the page is missing. */
  readonly askAgain: AskAgain;
}

/** Opens a board with the means of the browser. The caller has to stop the session. */
export async function openBoard(
  { board, person, right, clock, loadDocument, askAgain }: BoardAddress,
  events: SessionEvents,
): Promise<BoardSession> {
  // At once, because the storage can take a while.
  let early: Promise<BoardDocument & Unreadable> | null = loadWithParts(loadDocument);
  // Whoever waits for it hears about a failure.
  early.catch(() => undefined);
  const storage = await openBrowserQueue(person, board).catch(() => {
    events.storageFailed();
    return noStorage;
  });
  const hiddenStorage =
    storage === noStorage
      ? noHiddenStorage
      : await openBrowserHiddenNotes(person, board).catch(() => {
          events.storageFailed();
          return noHiddenStorage;
        });
  const session = new BoardSession(
    {
      person,
      storage,
      hiddenStorage,
      openSocket: socketTo(`/api/boards/${board}/live`),
      loadDocument: () => {
        const document = early ?? loadWithParts(loadDocument);
        early = null;
        return document;
      },
      loadHiding: () => import('../rounds/hidden-writing'),
      askAgain,
      explainRefusal: () => explainRefusal(board, person),
      historyStore: storage === noStorage ? noHistory : new TabHistory(person, board),
      clock,
      newId: () => crypto.randomUUID(),
      random: () => Math.random(),
    },
    events,
    right,
  );
  try {
    await session.start();
  } catch (error) {
    session.stop();
    throw error;
  }
  return session;
}

/** Begins with both at once, so that the first picture is complete without a second way to the server. */
async function loadWithParts(
  loadDocument: BoardAddress['loadDocument'],
): Promise<BoardDocument & Unreadable> {
  // The engine itself asks again for what is missing, and says so.
  const parts = loadEngineParts().catch(() => undefined);
  const [document, { needsLaterParts }] = await Promise.all([
    loadDocument(),
    import('@zukumi/engine'),
  ]);
  if (document.objects.some(needsLaterParts)) await parts;
  return document;
}

const noHistory: HistoryStore = {
  read: () => undefined,
  write: () => undefined,
  writeNow: () => undefined,
  close: () => undefined,
};

/** A refused upgrade looks like a lost network, but the board itself tells the difference. */
async function explainRefusal(board: Id, person: Id): Promise<FinalReason | null> {
  try {
    // What waits here belongs to one person and must never be sent for another.
    if ((await loadMe()).person.id !== person) return 'signed_out';
    await loadBoard(board);
    return null;
  } catch (error) {
    const code = failureCode(error);
    if (code === 'signed_out') return 'signed_out';
    return code === 'not_found' || code === 'reason_needed' ? 'no_access' : null;
  }
}

function socketTo(path: string): OpenSocket {
  return (events) => {
    const address = new URL(path, globalThis.location.href);
    address.protocol = address.protocol.replace('http', 'ws');
    const socket = new WebSocket(address);
    socket.addEventListener('open', () => {
      events.opened();
    });
    socket.addEventListener('message', ({ data }) => {
      if (typeof data === 'string') events.received(data);
    });
    socket.addEventListener('close', () => {
      events.closed();
    });
    return {
      send: (text) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(text);
      },
      close: () => {
        socket.close();
      },
    };
  };
}
