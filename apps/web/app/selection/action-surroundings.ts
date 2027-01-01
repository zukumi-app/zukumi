import type { Engine, EngineState } from '@zukumi/engine';
import type { BoardObject, DocumentView, Id, Point } from '@zukumi/model';
import type { ComputedRef, Ref, ShallowRef } from 'vue';
import type { Desk } from '../board/desk';
import type { Clip } from '../clipboard/board-clip';
import type { AskAgain } from '../loading/retry';
import type { HidingAction } from '../withheld/offered-hiding';
import type { Holder } from '../keyboard/areas';

/** The part of the board that is needed here. */
export interface ActionDesk extends Pick<Desk, 'perform' | 'prepare' | 'unnamedBy'> {
  readonly engine: Pick<Engine, 'bounds' | 'focus' | 'run' | 'select' | 'sizeOf'>;
  readonly session: { readonly view: DocumentView } | null;
}

export interface ActionSurroundings {
  desk: () => ActionDesk | null;
  readonly host: Readonly<Ref<Holder | null>>;
  readonly engineState: Readonly<ShallowRef<EngineState | null>>;
  readonly selected: ComputedRef<BoardObject[]>;
  readonly mayEdit: ComputedRef<boolean>;
  /** Only with full access. */
  readonly mayProtect: ComputedRef<boolean>;
  /** The person wants to see the selection as a grid first. */
  showGrid: () => void;
  /** The person wants to enter size, place and angle as numbers. */
  showMeasures: () => void;
  readonly board: Id;
  /** Gives the objects pictures of this board. */
  bringPictures: (clip: Clip) => Promise<readonly BoardObject[]>;
  /** Where the middle of what is pasted comes to lie. */
  placeToPaste: () => Point | undefined;
  /** Text from another program came out of the clipboard. */
  pasteText: (text: string, at: Point) => void;
  /** Says whether the board takes them. */
  pasteFiles: (files: readonly Blob[], at: Point) => boolean;
  copyLink: (object: Id) => void;
  /** Only the person sees the object. */
  isHidden: (object: Id) => boolean;
  /** Whether only the person will see a new note. */
  hidesNotes: () => boolean;
  /** The person finds the object unacceptable. */
  report: (object: Id) => void;
  /** Whether the board keeps who has created and changed an object, and the person may know. */
  readonly keepsInfo: ComputedRef<boolean>;
  /** The person wants to know who has created and changed the object. */
  showInfo: (object: Id) => void;
  /** Not during a round, because nothing can be secured beforehand while notes are hidden. */
  readonly mayClear: ComputedRef<boolean>;
  /** The person wants to empty the selected objects for the next group. */
  askToClear: (objects: readonly Id[]) => void;
  /** Whether others stop or start to see something. */
  readonly hiding: ComputedRef<HidingAction | null>;
  /** The person wants to hide something from others or show it again. */
  askToHide: (object: Id) => void;
  /** Who can take care of something themselves. Null while nobody may be named. */
  readonly own: ComputedRef<Id | null>;
  /** Whether this board wants people in charge. Those who are can always be taken off. */
  readonly isAssigning: ComputedRef<boolean>;
  /** The person wants to say who takes care of the selected objects. */
  askWhoTakesCare: () => void;
  /** Deletes what is selected, or asks first. */
  remove: () => void;
  /** The browser does not let the page read or write the clipboard. */
  clipboardRefused: () => void;
  /** The code for copies could not be loaded. */
  readonly askAgain: AskAgain;
}
