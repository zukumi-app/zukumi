import type { Engine, EngineOptions, Pin } from '@zukumi/engine';
import type { AssignableObject, Figures } from '~/people/use-figures';
import type { ChangeSummary } from '~/announce/describe-change';
import type { Arrange } from '~/board-file/bring-in';
import type { BoardAction } from '~/commands/command';
import type { SessionState, TalkMessage, WorkshopMessage } from '~/connection/session-contract';
import type { ExportPurpose } from '~/exporting/choices';
import type { BoardHandle } from '~/follow/gathering';
import type { EarlyKeys } from '~/keyboard/early-keys';
import type { StoredHiddenNote } from '~/rounds/hidden-storage';
import type { RoundMoment } from '~/rounds/round-moment';
import type { LateOutcome } from '~/rounds/routes';
import type { StartPlaces } from '~/rounds/start-places';
import type { Voting } from '~/votes/use-voting';
import type { ServerClock } from '~/workshop/server-clock';
import type { Aside, BoardDocument, BoardObject, Id, Unreadable } from '@zukumi/model';
import type {
  BoardDetails,
  Incognito,
  PeopleOnBoard,
  RoundInfo,
  ThreadAnchor,
  ToolName,
} from '@zukumi/model/service';
import type { EmitFn, ShortEmitsToObject } from 'vue';
import type { DeskListener } from '../desk';
import type { NotesAhead } from './notes-ahead';

/** The part of a ref that whoever only reads needs. */
export interface Now<Value> {
  readonly value: Value;
}

/** What the page tells the board. */
export interface BoardProps {
  board: BoardDetails;
  clock: ServerClock;
  loadDocument: () => Promise<BoardDocument & Unreadable>;
  /** Pressed while the board was loading. */
  earlyKeys: EarlyKeys;
  voting: Voting;
  isResultShown: boolean;
  round: RoundMoment | null;
  /** While nobody may learn who works where, or who has written what. */
  incognito: Incognito | null;
  /** What the present phase provides, `null` for everything. */
  phaseTools: readonly ToolName[] | null;
  /** Whether the person controls the workshop. */
  leadsRound: boolean;
  /** The same while there is no round. */
  mayStartRound: boolean;
  /** Whether the person may hide prepared contents from others. */
  mayHide: boolean;
  /** Shows a hidden note to everybody that came after the reveal. Says whether it worked. */
  addLate: (note: StoredHiddenNote) => Promise<LateOutcome | 'failed'>;
  /** Result of the last vote. */
  votes: ReadonlyMap<Id, number>;
  /** Answers whether the workshop has ended. */
  finishWorkshop: () => Promise<boolean>;
  /** Whether the server keeps earlier states of the board. */
  hasHistory: boolean;
  pins?: readonly Pin[];
  mayComment?: boolean;
  /** The frame to show as a slide. */
  slide?: Id | null;
  /** Whether the person presents the board to others. */
  isPresenting?: boolean;
  /** Whether the page knows what goes on in the workshop. Until then somebody may be presenting. */
  isWorkshopKnown?: boolean;
  /** Only the slide, and nothing on it can be changed. */
  isFull?: boolean;
  /** Something of the page lies over all of it, so nothing here takes the focus. */
  isCovered?: boolean;
}

/** The same with the values for what is left out. */
export type BoardInput = {
  readonly [Name in keyof BoardProps]-?: Exclude<BoardProps[Name], undefined>;
};

/** What the board tells the page. */
export interface BoardEvents {
  /** The person has moved the view away from the slide. */
  strayed: [];
  turn: [step: 1 | -1];
  session: [state: SessionState];
  workshop: [message: WorkshopMessage];
  talk: [message: TalkMessage];
  comment: [anchor: ThreadAnchor];
  pin: [pin: Id];
  changed: [];
  failed: [error: unknown];
  start: [view: BoardDetails['startView']];
  /** The person wants to change what applies to everybody. */
  settings: [];
  /** The person wants to start a round. */
  hide: [];
}

export type TellPage = EmitFn<ShortEmitsToObject<BoardEvents>>;

/** What the board and the page open together. */
export interface BoardModels {
  readonly isUnsavedOpen: Ref<boolean>;
  readonly isHelpOpen: Ref<boolean>;
  readonly exporting: Ref<ExportPurpose | null>;
  /** The person is about to end the workshop. */
  readonly isClosing: Ref<boolean>;
  readonly isFrameListOpen: Ref<boolean>;
  /** The whole board as a list beside the canvas. */
  readonly isOutlineOpen: Ref<boolean>;
  /** Told to the page, which marks the button that leads there. */
  readonly isSearchOpen: Ref<boolean>;
}

export type ActionTool = Extract<BoardAction, { type: 'tool' }>['tool'];

/** Turns the laser pointer on and off. */
export interface LaserSwitch {
  readonly isOn: boolean;
  readonly toggle: () => void;
}

/** Commands for what the person sees. */
export type ViewCommand =
  | 'zoom_in'
  | 'zoom_out'
  | 'zoom_reset'
  | 'show_all'
  | 'show_selection'
  | 'frames'
  | 'outline'
  | 'map'
  | 'pointers'
  | 'help'
  | 'palette'
  | 'search'
  | 'next_area';

/** Commands that change something or lead from object to object. */
export type EditCommand =
  | 'undo'
  | 'redo'
  | 'open'
  | 'cancel'
  | 'delete'
  | 'reverse'
  | 'select_all'
  | 'focus_next'
  | 'focus_previous'
  | 'menu';

/** All commands without a value of their own, except for those that change the selected objects. */
export type BoardCommand =
  | ViewCommand
  | EditCommand
  | 'move'
  | 'connect'
  | 'make_room'
  | 'sort'
  | 'deal'
  | 'templates'
  | 'hidden_writing'
  | 'export'
  | 'print'
  | 'several';

export type AddedChange = Extract<ChangeSummary, { type: 'added' }>;

export type CreateEngine = (options: EngineOptions) => Engine;
type LookName =
  | 'load'
  | 'loadMedia'
  | 'theme'
  | 'reducedMotion'
  | 'laser'
  | 'wheel'
  | 'notePaper'
  | 'prefersWebGpu'
  | 'authors'
  | 'figures'
  | 'mayProtect'
  | 'snapping'
  | 'grid';
export type EngineLook = Pick<EngineOptions, LookName>;
export type EngineRules = Omit<EngineOptions, LookName | 'host' | 'onIntent' | 'onState'>;

export type ChangeEvents = Pick<
  DeskListener,
  | 'engineChanged'
  | 'sessionChanged'
  | 'stepped'
  | 'committed'
  | 'kept'
  | 'mayDelete'
  | 'nothingBeyond'
  | 'duplicate'
  | 'boardChanged'
>;
export type TextEvents = Pick<
  DeskListener,
  'changed' | 'revertText' | 'write' | 'stopWriting' | 'check'
>;
export type PersonEvents = Pick<
  DeskListener,
  | 'chooseAssignee'
  | 'takeAssignee'
  | 'give'
  | 'pick'
  | 'linkBroken'
  | 'menu'
  | 'offerTarget'
  | 'comment'
  | 'pin'
>;
export type OthersEvents = Omit<
  DeskListener,
  keyof ChangeEvents | keyof TextEvents | keyof PersonEvents
>;

/** What the page can ask of the board. */
export interface BoardShown extends Pick<BoardHandle, 'show' | 'summon' | 'view'> {
  reveal: (anchor: ThreadAnchor) => void;
  notesAhead: () => Promise<NotesAhead>;
  /** Undo and redo reach what the server has done for the person, too. */
  record: (aside: Aside) => void;
  placing: () => Figures | null;
  assignable: () => AssignableObject | null;
  counts: () => ReadonlyMap<Id, number> | null;
  /** Every click on a note gives it to this person from now on. */
  hold: (person: Id) => void;
  assign: Figures['assign'];
  release: Figures['release'];
  place: Figures['place'];
  loadPeople: () => Promise<PeopleOnBoard>;
  placeFor: (anchor: ThreadAnchor) => ThreadAnchor;
  bringBack: (objects: readonly Id[]) => void;
  insertFromFile: (arranging: Promise<Arrange>) => Promise<void>;
  allObjects: () => BoardObject[];
  changeStart: (what: 'set' | 'remove') => void;
  searchCommands: () => void;
}

/** What the page can look up on the board. */
export interface BoardLookups extends Omit<BoardHandle, 'show' | 'summon' | 'view'> {
  nameOf: (object: Id) => string | null;
  objectOf: (object: Id) => BoardObject | undefined;
  askToHide: (object: Id) => void;
  removeObject: (object: Id) => void;
  toggleSearch: () => void;
  sortRound: (area: RoundInfo['area']) => void;
  /** Where a round can take place, `null` until there is a first picture. */
  startPlaces: () => StartPlaces | null;
}
