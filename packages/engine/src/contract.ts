import type {
  CreatableKind,
  BaseProps,
  BoardObject,
  CreateOperation,
  DocumentView,
  Id,
  InkColor,
  Language,
  ObjectKind,
  Operation,
  OwnText,
  Point,
  PresentPerson,
  PersonColor,
  Presence,
  Rect,
  RichText,
  SearchHit,
  Side,
  WritableProps,
} from '@zukumi/model';
import type { Alignment } from './arrange/align.ts';
import type { GridOptions } from './arrange/grid.ts';
import type { View } from './camera/view.ts';
import type { Apart } from './scene/open-scene.ts';
import type { Figure, TextReading } from './kinds/kind-view.ts';
import type { TableGrid } from './kinds/table.ts';
import type { Hyphenate, TextLine, WrittenPlace } from './text/index.ts';

/** Kinds that come into being with a tool. Stacks and figures come from other objects and people. */
export type ToolKind = Exclude<CreatableKind, 'stack' | 'person_figure'>;

/** What a tool creates: everything but place and layer. */
export type ObjectTemplate<K extends CreatableKind = CreatableKind> = {
  [Kind in K]: { kind: Kind; props: Omit<WritableProps<Kind>, keyof BaseProps> };
}[K];

/** Names a row or a column of a table like its entry in the properties. */
export type LineName = `${'rows' | 'columns'}/${Id}`;

export type Theme = 'light' | 'dark';
export type Tool = 'select' | 'hand' | 'comment' | 'eraser' | 'room' | 'laser' | ToolKind;

export interface EngineLabels {
  /** Name and short instruction of the canvas for screen readers. */
  readonly canvas: string;
  describe: (object: BoardObject) => string;
  /** Short name of an author beside somebody in charge. Null while nobody is to be named. */
  personName?: (account: Id) => string | null;
  /** The whole name of the person in charge, for whoever points at their circle. */
  fullName?: (account: Id) => string | null;
  /** What a drag on a pad does, shown when the pointer rests on it. */
  takeNote?: () => string;
  /** Said when only a part of the visible objects is listed. */
  total: (count: number) => string;
}

/**
 * The pointers of all other people: where they are, only while they draw with the laser, not at all,
 * or all alike at one point, so that nobody can tell who works where.
 */
export type OthersPointers = 'moving' | 'laser' | 'hidden' | Point;

export interface EngineSettings {
  readonly theme: Theme;
  /** Keeps the view, pointers of others, and what they drag from gliding. Nothing else moves by itself. */
  readonly reducedMotion: boolean;
  /** What turning the wheel does without a key. With Ctrl or Cmd it always zooms. */
  readonly wheel: 'pan' | 'zoom';
  /** The key with which a click extends the selection, besides Shift, and a drag does not snap. */
  readonly addKey: 'control' | 'meta';
  /** Raised notes bend at their lower corners. Nothing but their look changes. Flat if not given. */
  readonly notePaper?: 'flat' | 'raised';
  /** Draws with WebGPU instead of WebGL 2 where the browser can. Nothing else changes. */
  readonly prefersWebGpu?: boolean;
  readonly pointers?: OthersPointers;
  /** The colour in which others see the person point with the laser. Null while nobody may do so. */
  readonly laser?: PersonColor | null;
  /** What nobody else sees. Changes of everything else are worked out without it. */
  readonly apart?: Apart | null;
  /** How close something has to come to line up with its neighbours. Soft if not given. */
  readonly snapping?: 'off' | 'soft' | 'strong';
  /** Lines in board units on which objects come to lie where no neighbour is close. */
  readonly grid?: { readonly size: number } | null;
  /**
   * Names at the foot of notes, nobody if not given. Whoever is missing here is not shown. One of them
   * can stand for all notes that came from a file.
   */
  readonly authors?: {
    /** On hovering also those of the focus, and of a note that is selected alone. */
    readonly display: 'never' | 'on_hover' | 'always';
    readonly names: ReadonlyMap<Id, string>;
  };
  /**
   * The frame of a slide. The page covers everything beside it, so it is neither listed nor within
   * reach of the keyboard, and has no signs. Everything can be seen if not given.
   */
  readonly slide?: Id | null;
  /** What the board shows of people. Whoever is missing looks like everybody else who is. */
  readonly figures?: ReadonlyMap<Id, Figure>;
  /**
   * What the signs of texts mean that are not plain. Whoever is missing here shows its characters. Until
   * this is given, such texts are empty, because soon nobody would see the characters any more.
   */
  readonly readings?: ReadonlyMap<Id, TextReading>;
  readonly readOnly: boolean;
  /** Whether the person may change protected objects. For everybody else they are like locked ones. */
  readonly mayProtect?: boolean;
  readonly boardLanguage: Language;
  /** Null until the patterns are loaded, or if the language has none. */
  readonly hyphenate: Hyphenate | null;
  readonly templates: { readonly [K in ToolKind]: ObjectTemplate<K> };
  /**
   * Whether a click on the name of the person in charge asks for another one, as it does if not given.
   * Otherwise it means the object. The name can be pulled off either way.
   */
  readonly asksAssignee?: boolean;
  /** Whether the eraser takes whole lines or only the part below it. */
  readonly eraser: 'whole' | 'part';
  /**
   * Whether the server would refuse to change an object, for example because it is protected. Making
   * room leaves it where it is. Nothing is fixed if not given.
   */
  readonly isFixed?: (object: BoardObject) => boolean;
  /** Pads this person can take no note from right now, none if not given. */
  readonly closedPads?: ReadonlySet<Id>;
  readonly labels: EngineLabels;
}

export interface EngineOptions extends EngineSettings {
  readonly host: HTMLElement;
  /** Loads the pictures of the board. It fails only if there is no such picture. */
  readonly loadMedia: (media: Id) => Promise<ImageBitmap>;
  /** How to load what is not there from the start, for whoever offers to try again. */
  readonly load?: <Part>(load: () => Promise<Part>) => Promise<Part>;
  newId: () => Id;
  /** Called within the input event. */
  onIntent: (intent: Intent) => void;
  /** Called only if something has changed: once per frame, and at once when the selection may be another one. */
  onState: (state: EngineState) => void;
}

export type Command =
  | {
      readonly type:
        | 'select_all'
        | 'delete'
        | 'toggle_focused'
        | 'extend_focused'
        | 'focus_next'
        | 'focus_previous'
        | 'open_focused'
        | 'cancel'
        | 'place_at_center';
    }
  | { readonly type: 'multi_select'; readonly on: boolean }
  /** Clicks only tell which object was meant. It is neither selected nor opened. */
  | { readonly type: 'pick_objects'; readonly on: boolean }
  /** Board units for the selection. Without a selection the view moves in larger steps. */
  | { readonly type: 'nudge'; readonly dx: number; readonly dy: number }
  | { readonly type: 'hold_hand'; readonly on: boolean }
  /** The next drag makes room between objects, whatever the tool. */
  | { readonly type: 'hold_room'; readonly on: boolean }
  /** From the one selected pad, onto free space. */
  | { readonly type: 'take_note' }
  /** Opens a new text on the one selected connector, where there is most room for it. */
  | { readonly type: 'add_caption' }
  /** The next text on the one selected connector is moved by `nudge` until something else is chosen. */
  | { readonly type: 'choose_caption' }
  /** The row or column of the one selected table that `nudge` and `delete` mean from now on. */
  | { readonly type: 'choose_line'; readonly line: LineName | null }
  /** Makes the chosen row or column as large as its texts need. */
  | { readonly type: 'fit_line' }
  /** The end of the one selected connector that `nudge` moves until something else is chosen. */
  | { readonly type: 'choose_end'; readonly end: 'start' | 'end' }
  /** For the one selected object, like a click on its connection point. */
  | { readonly type: 'follow'; readonly side: Side }
  /** Puts an object like the first one into the one selected connector, and opens it. */
  | { readonly type: 'insert_step' }
  /** Selected connectors lead the other way: their tips change places. */
  | { readonly type: 'reverse' }
  /** The chosen end, or both of all selected connectors, find their place at an object by themselves. */
  | { readonly type: 'loosen_ends' }
  // The following change the selected objects, except for fixed ones. Groups and frames count as
  // one object.
  | { readonly type: 'align'; readonly to: Alignment }
  | { readonly type: 'distribute'; readonly along: 'x' | 'y' }
  /** A group goes by the levels that are open around the selection. */
  | { readonly type: 'group' }
  | { readonly type: 'ungroup' | 'lock' | 'unlock' }
  /** Past the next overlapping object, or past everything. */
  | { readonly type: 'to_front' | 'to_back' | 'to_top' | 'to_bottom' }
  /** Board units. Kinds with fixed proportions follow the first one that is given. */
  | { readonly type: 'resize'; readonly width?: number; readonly height?: number }
  /** Degrees, clockwise. */
  | { readonly type: 'turn_to'; readonly rotation: number }
  /** The top left corner of the selection, in board units. */
  | { readonly type: 'move_to'; readonly x: number; readonly y: number }
  /** Gives the selected notes the smallest font size that one of them has by itself. */
  | { readonly type: 'even_font_sizes' }
  /** Puts a frame around the selection and opens its title. */
  | { readonly type: 'frame_selection' };

export type Intent =
  | {
      readonly type: 'commit';
      readonly operations: Operation[];
      /** Selection after the change, for undo and redo. */
      readonly select: Id[];
      /** Nothing of it counts if somebody else has deleted one of these in the meantime. */
      readonly onlyIf?: Id[];
      /** What some texts say afterwards. Only the page knows the format in which they are saved. */
      readonly texts?: readonly OwnText[];
      /** How many connectors are deleted only because of what they were at. */
      readonly connectorsAlong?: number;
    }
  | {
      readonly type: 'write';
      readonly object: BoardObject;
      readonly field: string;
      /** The object, or its place for this text, is not in the document yet. */
      readonly draft: boolean;
      /**
       * A point in CSS pixels within the host, where the person pressed. If the characters stand
       * elsewhere while somebody writes, it is the place among them.
       */
      readonly caret: 'end' | Point | WrittenPlace;
    }
  | { readonly type: 'stop_writing' }
  | { readonly type: 'menu'; readonly at: Point; readonly objects: Id[] }
  /** The person wants to comment on an object, or on a point of the board if there is none. */
  | { readonly type: 'comment'; readonly at: Point; readonly object: Id | null }
  | { readonly type: 'pin'; readonly pin: Id }
  /** The person has ticked an item of a check list, or opened it again. */
  | {
      readonly type: 'check';
      readonly object: Id;
      readonly field: string;
      readonly paragraph: number;
      /** As it shall be from now on. */
      readonly checked: boolean;
    }
  /** The person has pressed the name of whoever takes care of an object. */
  | {
      readonly type: 'choose_assignee';
      readonly object: Id;
      /** CSS pixels within the host. */
      readonly at: Point;
    }
  /** An object was clicked, or opened with the keyboard, while the page asks for objects. */
  | { readonly type: 'pick'; readonly object: Id }
  /** The person pulls one of those names off the object. The page follows the pointer from now on. */
  | {
      readonly type: 'take_assignee';
      readonly object: Id;
      /** Whose name it is. */
      readonly person: Id;
      readonly pointer: number;
      /** CSS pixels within the host. */
      readonly at: Point;
    }
  /** The figure of a person was dropped on an object they shall take care of. */
  | { readonly type: 'give'; readonly person: Id; readonly object: Id }
  /** A connector ends where nothing is. The person chooses what to put there, or leaves it free. */
  | {
      readonly type: 'offer_target';
      /** CSS pixels within the host. */
      readonly at: Point;
      readonly from: Id;
      readonly connector: Extract<CreateOperation, { kind: 'connector' }>;
    }
  /** Somebody wanted room, but nothing that could move lies to the right of the line or below it. */
  | { readonly type: 'nothing_beyond'; readonly axis: 'x' | 'y' }
  /** Copies of these objects were laid down, this far from where the objects are. */
  | { readonly type: 'duplicate'; readonly objects: Id[]; readonly by: Point }
  | {
      readonly type: 'presence';
      readonly pointer: Point | null;
      readonly moving: Presence['moving'];
      /** Draws with the laser pointer. */
      readonly isPointing: boolean;
    };

export type GestureName =
  | 'none'
  | 'pan'
  | 'move'
  | 'scale'
  | 'marquee'
  | 'place'
  | 'draw'
  | 'turn'
  | 'connect'
  | 'room'
  | 'laser'
  | 'grid';

export interface EngineState {
  readonly tool: Tool;
  readonly toolKept: boolean;
  readonly selection: readonly Id[];
  readonly selectedBy: 'pointer' | 'keyboard' | 'program';
  /** CSS pixels within the host. */
  readonly selectionBounds: Rect | null;
  /** At least two selected things can be put in order right now. */
  readonly canFormGrid: boolean;
  readonly focus: Id | null;
  /** The text on the one selected connector that a person has chosen. */
  readonly chosenCaption?: string | null;
  /** The row or column of the one selected table that a person has chosen. */
  readonly chosenLine?: LineName | null;
  readonly gesture: GestureName;
  /** What is shown right now, also on the way to another place. */
  readonly view: View;
  /** Where the view will come to rest. What others and the next visit should know. */
  readonly goal: View;
  /** Radians, clockwise from the right. Null while content is visible or the board is empty. */
  readonly contentDirection: number | null;
  readonly graphics: 'ok' | 'restoring' | 'unavailable';
  /** Once it has failed, the board goes on with WebGL 2 until it is opened again. */
  readonly webGpu: 'off' | 'starting' | 'on' | 'failed';
}

/** Glides to another place, unless the person prefers less motion, writes or drags. */
export interface CameraControl {
  /** Where the view will come to rest, also while it still glides there. */
  readonly view: View;
  /** Never glides. */
  jumpTo: (view: View) => void;
  glideTo: (view: View) => void;
  /** Whatever moves the view within the call jumps, for example when a board opens. */
  atOnce: (move: () => void) => void;
  zoomBy: (factor: number, anchor?: Point) => void;
  resetZoom: () => void;
  show: (target: 'all' | 'selection' | readonly Id[]) => void;
  /** Shows an object as large as it fits between the covered parts, for example a slide. */
  fill: (object: Id) => void;
  /**
   * An object, or an area in board units. `above` is the room the page needs over it for something of
   * its own, in CSS pixels.
   */
  ensureVisible: (target: Id | Rect, above?: number) => void;
  /** Moves only as far as needed to show all of them, and zooms out only if they need more room. */
  include: (ids: readonly Id[], above?: number) => void;
  /** Moves only as far as needed, and comes closer only if the hit would be too small to read. */
  showHit: (hit: SearchHit) => void;
}

/** Everything a writing field needs to lie exactly over the drawn text. */
export interface TextFrame {
  /** CSS matrix with its origin in the top left corner of the host. */
  readonly matrix: readonly [number, number, number, number, number, number];
  /** Size before the matrix. */
  readonly width: number;
  readonly height: number;
  readonly offsetTop: number;
  /** Whether the letters are those of a program. */
  readonly isCode: boolean;
  /** Of characters without a size of their own. Each line says how high it is. */
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly color: string;
  /** Colours of single characters, as they are readable on this ground. */
  readonly inks: Readonly<Record<InkColor, string>>;
  readonly language: Language;
  readonly lines: readonly TextLine[];
  /** Width to save for text that grows with its content. */
  readonly measuredWidth: number;
  readonly overflows: boolean;
}

export interface WritingSession {
  readonly frame: TextFrame;
  /** Until the font is there, nobody knows where the text lies, and the frame is empty. */
  readonly isPlaced: boolean;
  /** Not to be called while an input method composes. */
  setContent: (content: RichText) => TextFrame;
  /** Told when the camera or the object has moved. Returns how to stop. */
  onFrame: (listener: (frame: TextFrame) => void) => () => void;
  /** The first character has arrived in a field that was waiting. */
  start: () => void;
  /** The canvas draws the text again. */
  end: () => void;
}

/** Room between objects that is being made or closed, without a pointer. */
export interface RoomSession {
  /** Negative: how far the gap can be closed before something touches. Board units. */
  readonly least: number;
  readonly most: number;
  /** Objects that stay although they lie beyond the line. */
  readonly held: number;
  widen: (distance: number) => void;
  finish: () => void;
  cancel: () => void;
}

/** The selection as a grid that somebody is choosing. The objects themselves show it. */
export interface GridSession {
  readonly columns: number;
  /** One column more or less, as far as there is room for it. */
  step: (by: 1 | -1) => void;
  /** As many columns as come closest to a selection this much wider than it was. CSS pixels. */
  widen: (by: number) => void;
  finish: () => void;
  cancel: () => void;
}

/** A sign that people can press, at the upper right corner of an object or at a point. */
export interface Pin {
  readonly id: Id;
  readonly anchor:
    | { readonly type: 'object'; readonly object: Id }
    | { readonly type: 'point'; readonly at: Point };
  /** For screen readers. */
  readonly label: string;
  /** At most three characters. */
  readonly sign: string;
  readonly isUnread: boolean;
  readonly isOpen: boolean;
}

/** A short text at a lower corner of an object. What it says belongs in its description, too. */
export interface Badge {
  readonly object: Id;
  /** Votes stand on the right, reactions on the left. */
  readonly corner: 'left' | 'right';
  readonly text: string;
  /** Stands out, for what is the person's own. */
  readonly isStrong: boolean;
}

export interface ArrangePlan {
  /** The objects at their new places, for a preview. */
  readonly objects: readonly BoardObject[];
  readonly operations: Operation[];
}

export interface Engine {
  setDocument: (view: DocumentView) => void;
  invalidate: (ids: ReadonlySet<Id>) => void;
  /** Drawn and listed, but not part of the document. */
  setDraft: (object: BoardObject | null) => void;
  /**
   * Shows new objects, or known ones at another place, until the person confirms or gives up. They
   * are drawn at half opacity and can neither be hit nor listed. An empty list ends it.
   */
  setPreview: (objects: readonly BoardObject[]) => void;
  /**
   * Shows objects as if they were changed already, for as long as somebody tries out how that looks.
   * Nothing is saved. An empty list ends it.
   */
  tryOut: (operations: readonly Operation[]) => void;
  update: (settings: Partial<EngineSettings>) => void;
  setPeople: (people: readonly PresentPerson[]) => void;
  setPins: (pins: readonly Pin[]) => void;
  setBadges: (badges: readonly Badge[]) => void;
  /** Frames what a search has found, and the hit with the given index more strongly. */
  highlight: (hits: readonly SearchHit[], current: number) => void;
  /** All objects from top to bottom, what a frame holds directly after the frame. With a slide only those on it. */
  readingOrder: () => readonly Id[];
  /** Covered parts of the canvas in CSS pixels. */
  setObstacles: (rects: readonly Rect[]) => void;
  setTool: (tool: Tool, keep: boolean) => void;
  select: (ids: readonly Id[]) => void;
  /** False if the focus is already at the last object that way. Then the key is the browser's. */
  run: (command: Command) => boolean;
  /** Continues a drag that began in the toolbar. The event is the one that passed the threshold. */
  beginPlacing: (template: ObjectTemplate, event: PointerEvent) => void;
  /**
   * Pushes aside what lies to the right of the selection or below it. Without a selection the middle
   * of the view counts. The board shows it until the person confirms or gives up. Any other gesture
   * on the canvas gives up as well, and then the state no longer names it as the gesture. Null until
   * the code for it has loaded, which begins with the document.
   */
  makeRoom: (axis: 'x' | 'y') => RoomSession | null;
  /** Calls back once the code for commands has loaded, at once if it is there. */
  afterLoading: (act: () => void) => void;
  /**
   * Puts the selection into the grid that is most like its present shape. Nothing is saved before the
   * end. Null if fewer than two things are free. Another gesture on the canvas gives up as well.
   */
  formGrid: () => GridSession | null;
  /** Leads a connector from an object to the next click, or to the object in focus on `open_focused`. */
  startConnecting: (from: Id) => void;
  /** The objects in rows and columns. Nothing changes before someone commits the operations. */
  arrangeAsGrid: (ids: readonly Id[], options: GridOptions) => ArrangePlan;
  /**
   * The topmost object of these kinds at a point, for something dragged onto the board from outside.
   * It takes CSS pixels within the host and returns board units.
   */
  dropTargetAt: (at: Point, kinds: readonly ObjectKind[]) => { object: Id | null; at: Point };
  /** Frames an object until the next call, null for none. */
  markTarget: (object: Id | null) => void;
  nextNotePlace: (from: Id, direction: 'right' | 'below') => Point;
  /** A new object keeps clear of everything, as far as others may know about it. */
  freePlace: (size: { width: number; height: number }, kind?: ObjectKind) => Point;
  /** The same for new frames. They keep clear of others, which are there to be filled. */
  freePlaceForFrames: (size: { width: number; height: number }) => Point;
  /** How large an object would be with its texts, also one that is not on the board yet. */
  sizeOf: (object: BoardObject) => { readonly width: number; readonly height: number };
  /** Font size at scale 1 that its text has found room in, null as long as nobody can know. */
  fontSizeOf: (object: BoardObject) => number | null;
  /** Free places for a block of equal objects, row by row. */
  gridPlaces: (
    size: { width: number; height: number },
    count: number,
    kind?: ObjectKind,
  ) => Point[];
  /** Board units. */
  bounds: (id: Id) => Rect | null;
  /** How far badges stand out below an object, in board units. */
  badgeReach: (id: Id) => number;
  /** Measured tracks relative to the table in board units, including rows enlarged by text. */
  tableGrid: (id: Id) => TableGrid | null;
  /** Where the first card of a kanban board begins, from its upper edge in board units. */
  cardsTop: (kanban: Id) => number | null;
  /**
   * What a connector covers, in board units: its middle, as large as its label, and all of it with
   * its texts. Null for everything else.
   */
  lineAreas: (connector: Id) => { readonly middle: Rect; readonly outline: Rect } | null;
  /** Whether no other object lies within a distance from a point beside one, in CSS pixels. */
  isFreeBeside: (object: Id, at: Point, reach: number) => boolean;
  /** Draws the whole board on a canvas of the page, which also moves the view. Returns how to stop. */
  attachMinimap: (canvas: HTMLCanvasElement) => () => void;
  readonly camera: CameraControl;
  /**
   * Lets a field in the document show the text. While the field only waits for the first character,
   * the object keeps its handles and everything else a selected object has.
   */
  beginWriting: (
    object: Id,
    field: string,
    options?: { readonly waits: boolean },
  ) => WritingSession;
  focus: () => void;
  destroy: () => void;
}
