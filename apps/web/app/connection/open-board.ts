import type { BoardDocument, Id, Right } from '@zukumi/model';
import { failureCode } from '../api/request';
import { loadDocument } from '../api/board-content';
import { loadBoard, loadMe } from '../api/routes';
import { loadEngineParts } from '../board/engine-parts';
import { BoardSession, type SessionEvents, type SessionPorts } from './board-session';
import { openBrowserQueue } from './browser-queue';
import type { FinalReason, OpenSocket } from './live-connection';
import type { AskAgain } from '../loading/retry';
import type { ServerClock } from '../workshop/server-clock';
import { openBrowserHiddenNotes } from '../rounds/browser-hidden-notes';
import { noHiddenStorage } from '../rounds/hidden-storage';
import { noStorage } from './queue-storage';

export interface BoardAddress {
  readonly board: Id;
  readonly person: Id;
  readonly right: Right;
  readonly clock: Pick<ServerClock, 'at'>;
  /** Tells the person that a part of the page is missing. */
  readonly askAgain: AskAgain;
}

/** Opens a board with the means of the browser. The caller has to stop the session. */
export async function openBoard(
  { board, person, right, clock, askAgain }: BoardAddress,
  events: SessionEvents,
): Promise<BoardSession> {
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
      loadDocument: () => loadWithParts(board),
      loadHiding: () => import('../rounds/hidden-writing'),
      askAgain,
      explainRefusal: () => explainRefusal(board, person),
      historyStore: storage === noStorage ? noHistory : historyOf(person, board),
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
async function loadWithParts(board: Id): Promise<BoardDocument> {
  // The engine itself asks again for what is missing, and says so.
  const parts = loadEngineParts().catch(() => undefined);
  const [document, { needsLaterParts }] = await Promise.all([
    loadDocument(board),
    import('@zukumi/engine'),
  ]);
  if (document.objects.some(needsLaterParts)) await parts;
  return document;
}

const noHistory: SessionPorts['historyStore'] = {
  read: () => undefined,
  write: () => undefined,
};

/** Survives a reload of the same tab. */
function historyOf(person: Id, board: Id): SessionPorts['historyStore'] {
  const key = `zukumi-history/${person}/${board}`;
  return {
    read: () => sessionStorage.getItem(key) ?? undefined,
    write: (history) => {
      try {
        sessionStorage.setItem(key, history);
      } catch {
        // Full storage must not stop the change itself. An outdated history would undo the wrong steps.
        sessionStorage.removeItem(key);
      }
    },
  };
}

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
