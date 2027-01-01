import type { Engine } from '@zukumi/engine';
import type { AnyInk, BoardObject, Id, Operation } from '@zukumi/model';
import type { BoardSession } from '../connection/board-session';
import type { SessionState } from '../connection/session-contract';
import type { CellSize, SizeCommand } from './cell-look';
import type { ObjectSize } from './object-size';
import type { TextCommand } from './text-commands';
import type { BarWish, Caret, TextField, TextFieldOptions, TextFormat } from './text-field';

/** The part of the session that writing needs. */
export interface WrittenSession extends Pick<
  BoardSession,
  | 'applyText'
  | 'forgetText'
  | 'isUntouched'
  | 'keepText'
  | 'markUnsent'
  | 'perform'
  | 'redo'
  | 'showPresence'
  | 'textTools'
  | 'undo'
  | 'view'
  | 'whenSafe'
> {
  readonly state: Pick<SessionState, 'keptTexts'>;
}

/** The part of the open board that writing needs. */
export interface WritingBoard {
  readonly engine: Engine;
  readonly session: WrittenSession | null;
}

/** Opens a field at a certain place of the page, which only the field itself looks at. */
export type OpenField = (options: Omit<TextFieldOptions, 'parent'>) => TextField;

/** What the bar for text shows. */
export interface ShownFormat extends TextFormat {
  /** What a size chosen for all words counts for, `null` if they have none together. */
  readonly size: CellSize | ObjectSize | null;
  /** The colour that the object keeps for all words, `null` if only the words have one. */
  readonly ink: AnyInk | null;
}

/** Gives all words a colour that the object keeps. */
export interface InkCommand {
  readonly type: 'ink';
  readonly color: AnyInk;
}

export type BarCommand = TextCommand | SizeCommand | InkCommand;

export interface WritingDeskOptions {
  readonly engine: Engine;
  readonly session: WrittenSession;
  /** Over the canvas. */
  readonly openField: OpenField;
  readonly labelFor: (object: BoardObject) => string;
  /** The person may no longer write in it. */
  readonly isFixed: (object: BoardObject) => boolean;
  /** Without a text the object stays empty, because others could read along during a round. */
  readonly staysEmpty: (object: BoardObject) => boolean;
  /** The object being written in, `null` if there is none or the field only waits. */
  readonly changed: (object: Id | null) => void;
  /** What the bar for text shows, `null` while nobody writes. */
  readonly formatted: (format: ShownFormat | null) => void;
  /** The person has asked for something in the bar with a key. */
  readonly asked: (wish: BarWish) => void;
  /** Items of a check list are done or open now, which screen readers want to hear about. */
  readonly checked: (isDone: boolean) => void;
  /** A text had no room for what the person has just typed or pasted. */
  readonly full: () => void;
  /** Writing has ended without the person wanting it. */
  readonly interrupted: () => void;
  /** Another note has been added to go on with. */
  readonly added: (operations: readonly Operation[]) => void;
}

export interface CheckedItem {
  readonly object: Id;
  readonly field: string;
  readonly paragraph: number;
  /** The new state. */
  readonly checked: boolean;
}

export interface WritingStart {
  readonly object: BoardObject;
  readonly field: string;
  /** The object, or its place for this text, is not on the board yet. It gets there with the first character. */
  readonly isDraft: boolean;
  readonly caret: Caret;
  /** Only listens for the first character. */
  readonly isWaiting?: boolean;
  /** The note that lies ready on an empty board. It stays there when the person looks elsewhere. */
  readonly isInvitation?: boolean;
  /** Leaves the focus where it is, because the person has gone on to something else. */
  readonly keepsFocus?: boolean;
  /** Takes the field instead of the canvas. */
  readonly host?: FieldHost;
}

/** A place in the page for the field, away from the canvas. */
export interface WritingHost extends Omit<FieldHost, 'openField'> {
  readonly element: HTMLElement;
}

/** The same as the desk sees it. */
export interface FieldHost {
  readonly openField: OpenField;
  /** The person wants to go on with another note. */
  readonly next: () => void;
  /** The person has finished. Nobody is told when writing ends for another reason. */
  readonly left: () => void;
  /** The marked text is to get a link. Tells where it leads now. */
  readonly linkAsked: (current: string | null) => void;
}
