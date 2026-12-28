import type { ClientMessage, Id, PresentPerson, ServerMessage } from '@zukumi/model';
import type { BoardHint } from '../bus/hints.ts';
import type { BoardNumbers } from '../document/documents.ts';
import type { Connection } from './connection.ts';

/**
 * A part of the live board with messages of its own. Every room has one instance of it. Whoever keeps
 * a board quiet does so from the beginning, until it knows that nothing has to be hidden.
 */
export interface RoomExtension {
  readonly accepts: readonly ClientMessage['type'][];
  /** Everybody arriving waits for it. For whoever keeps a board quiet until it knows more. */
  ready?: () => Promise<void>;
  /** Right after the catch-up. Entries may already follow. */
  greeted: (connection: Connection) => Promise<void>;
  receive: (connection: Connection, message: ClientMessage) => Promise<void>;
  hint: (hint: BoardHint) => void;
  /** Regular comparison with the database, because hints can get lost. */
  compare: (numbers: BoardNumbers) => Promise<void>;
  rightChanged: (connection: Connection) => void;
  left: (connection: Connection) => void;
  /** Nobody is connected any more. */
  close: () => void;
}

export interface ExtendedRoom {
  readonly board: Id;
  readonly connections: ReadonlySet<Connection>;
  /** On any instance. */
  everyone: () => readonly PresentPerson[];
  /** To everybody connected to this instance. */
  broadcast: (message: ServerMessage) => void;
  /** To the other instances. */
  publish: (hint: BoardHint) => void;
  /** While quiet, everybody only learns who is there. */
  setQuiet: (isQuiet: boolean) => void;
  isQuiet: () => boolean;
  /** Only for connections to this instance, others are ignored. `null` lowers the hand. */
  changeHand: (connection: Id, raisedAt: string | null) => void;
}

export type CreateRoomExtension = (room: ExtendedRoom) => RoomExtension;
