import type {
  Aside,
  BoardDocument,
  DocumentView,
  Id,
  SentOperation,
  Overruled,
  OwnText,
  PresentPerson,
  QueuedTransaction,
  RejectReason,
  Right,
  ServerMessage,
  TextChange,
  Unreadable,
  WritingPhase,
} from '@zukumi/model';
import type * as textFormat from '@zukumi/model/text';
import type { AskAgain } from '../loading/retry';
import type { MissingPicture } from '../media/picture-uploads';
import type { HiddenStorage, StoredHiddenNote } from '../rounds/hidden-storage';
import type * as hiding from '../rounds/hidden-writing';
import type { ServerClock } from '../workshop/server-clock';
import type { ConnectionState, FinalReason, OpenSocket } from './live-connection';
import type { QueueStorage, StoredText } from './queue-storage';
import type { SaveStatus } from './save-status';
import type { HistoryStore } from './tab-history';

/** Loaded only when it is needed, because it is large. */
export type TextTools = Pick<typeof textFormat, 'contentUpdate' | 'replaceRanges' | 'withLook'>;

export interface SessionPorts {
  /** What waits here belongs to this person and must never be sent for another one. */
  readonly person: Id;
  readonly storage: QueueStorage;
  /** Apart from the queue, so that nothing hidden is ever sent as an ordinary change. */
  readonly hiddenStorage: HiddenStorage;
  readonly openSocket: OpenSocket;
  readonly loadDocument: () => Promise<BoardDocument & Unreadable>;
  /** What only a round needs. The first picture does without it. */
  readonly loadHiding: () => Promise<Pick<typeof hiding, 'HiddenWriting'>>;
  /** Only after a second failure. The board goes on working meanwhile, but without a connection. */
  readonly askAgain: AskAgain;
  readonly explainRefusal: () => Promise<FinalReason | null>;
  readonly historyStore: HistoryStore;
  /** Tells when everybody sees what the server has announced for later. */
  readonly clock: Pick<ServerClock, 'at'>;
  readonly newId: () => Id;
  readonly random: () => number;
}

/** Everything the page shows about the connection. Replaced as a whole when something changes. */
export interface SessionState {
  readonly connection: ConnectionState;
  readonly status: SaveStatus;
  /** Objects with changes the server has not confirmed. */
  readonly waitingObjects: number;
  /** Objects of the board that are missing here, because they are not valid. */
  readonly unreadable: number;
  readonly right: Right;
  readonly people: readonly PresentPerson[];
  readonly keptTexts: readonly StoredText[];
  readonly overruled: readonly Overruled[];
  /** Too old to be sent without asking. */
  readonly undecided: readonly QueuedTransaction[];
  /** Hidden notes that came after the reveal. */
  readonly lateNotes: readonly StoredHiddenNote[];
}

/** What the workshop and the views of others need to know. The board itself does without it. */
export type WorkshopMessage =
  | Extract<
      ServerMessage,
      {
        type:
          | 'workshop'
          | 'summoned'
          | 'moderation_requested'
          | 'vote_progress'
          | 'round_progress'
          | 'own_hidden_notes';
      }
    >
  /** A new connection, with the time of the server. */
  | { readonly type: 'connected'; readonly serverTime: string }
  /** The person has voted in another tab. */
  | { readonly type: 'own_votes_changed' }
  /** Somebody has reacted to a note. */
  | { readonly type: 'reactions_changed' }
  /** Somebody has reported an object or dealt with a report. */
  | { readonly type: 'reports_changed' }
  /** Somebody has hidden something from others or shown it again. */
  | { readonly type: 'withheld_changed' };

export type TalkMessage = Extract<ServerMessage, { type: 'threads' | 'notified' }>;

export interface SessionEvents {
  /** The whole board, with the objects that are different from before. */
  readonly loaded: (view: DocumentView, changed: ReadonlySet<Id>) => void;
  readonly changed: (ids: ReadonlySet<Id>) => void;
  /** Undo would now take back something else than before. */
  readonly stepped: () => void;
  readonly stateChanged: (state: SessionState) => void;
  /** Someone else has changed this many objects. */
  readonly othersChanged: (count: number) => void;
  /** Name or language of the board have changed. */
  readonly boardChanged: () => void;
  readonly workshopMessage: (message: WorkshopMessage) => void;
  /** About comments and notifications. */
  readonly talkMessage: (message: TalkMessage) => void;
  readonly rejected: (reason: RejectReason) => void;
  /** A picture was refused, because the server does not have it any more. */
  readonly pictureMissing: (picture: MissingPicture) => void;
  /** A round began while something was on its way. It goes on hidden. */
  readonly hidden: (notes: number) => void;
  /** The person has added something during a round that everybody sees at once. */
  readonly addedOpenly: () => void;
  /** The server has put own hidden notes somewhere else. */
  readonly placed: (notes: ReadonlySet<Id>) => void;
  /** Everybody sees these now. */
  readonly revealed: (notes: ReadonlySet<Id>) => void;
  /** Own notes now lie among all others, and nothing may tell which ones they are. */
  readonly unnamed: (notes: ReadonlySet<Id>) => void;
  /** Changes can no longer be kept for later. */
  readonly storageFailed: () => void;
}

export interface Gesture {
  readonly operations: readonly SentOperation[];
  readonly selectBefore?: readonly Id[];
  readonly selectAfter?: readonly Id[];
  readonly texts?: readonly OwnText[];
  /** Nothing of it counts if somebody else has deleted one of these in the meantime. */
  readonly onlyIf?: readonly Id[];
  /** Typing without leaving the field is one step for undo. */
  readonly phase?: WritingPhase;
  /** Texts changed in one go instead of being typed, for undo. */
  readonly contents?: readonly TextChange[];
  readonly aside?: Aside;
  /** The round it was made in, if that keeps the name and the change had to wait for something. */
  readonly unnamedBy?: Id | undefined;
}
