import type { EngineState } from '@zukumi/engine';
import type { BoardObject, Id, Operation } from '@zukumi/model';
import type { ComputedRef, Ref, ShallowRef } from 'vue';
import type { CarriedField } from '../first-sentence/carried';
import type { EarlyKeys } from '../keyboard/early-keys';
import type { AskAgain } from '../loading/retry';
import type { Templates } from '../toolbar/templates';
import type { BegunStorage } from './begun-texts';
import type { WriteIntent } from './early-writing';
import type { BarWish } from './text-field';
import type {
  BarCommand,
  CheckedItem,
  ShownFormat,
  WritingBoard,
  WritingHost,
} from './writing-contract';

/** What writing needs from the page around it. */
export interface WritingSurroundings {
  /** Lies exactly over the canvas. */
  readonly parent: Readonly<Ref<HTMLElement | null>>;
  readonly begun: BegunStorage;
  /** Pressed while the board was loading. */
  readonly earlyKeys: EarlyKeys;
  /** Hands over the field somebody has come here with, once. */
  readonly takeCarried: () => CarriedField | null;
  readonly engineState: Readonly<ShallowRef<EngineState | null>>;
  readonly mayEdit: ComputedRef<boolean>;
  /** Whether the next character goes on with the chosen object. During a vote and in a menu, keys mean something else. */
  readonly continuesChosen: Readonly<Ref<boolean>>;
  readonly templates: () => Templates;
  readonly nameOf: (object: BoardObject) => string;
  /** Nobody can write in such an object, or this person cannot. */
  readonly isFixed: (object: BoardObject) => boolean;
  /** Without a text the object stays empty, because others could read along during a round. */
  readonly staysEmpty: (object: BoardObject) => boolean;
  /** Writing goes on in a new note next to such an object. */
  readonly divertedFromEmpty: () => void;
  /** An empty board has a note ready, and the person hears about it. */
  readonly invited: () => void;
  readonly interrupted: () => void;
  /** Items of a check list are done or open now. */
  readonly checked: (isDone: boolean) => void;
  /** A text had no room for what the person has just typed or pasted. */
  readonly full: () => void;
  /** The person wants to go on in the bar for text. */
  readonly asked: (wish: BarWish) => void;
  /** Writing has led on to something new, which screen readers want to hear about. */
  readonly added: (operations: readonly Operation[]) => void;
  /** The field could not be loaded. What has been typed stays until it is. */
  readonly askAgain: AskAgain;
}

/** What the page can do with the writing field. */
export interface Writing {
  /** The object the person is writing in. */
  readonly object: Readonly<ShallowRef<Id | null>>;
  /** What the bar for text shows, `null` while nobody writes. */
  readonly format: Readonly<ShallowRef<ShownFormat | null>>;
  readonly run: (command: BarCommand) => void;
  /** Someone has pressed a box on the board. */
  readonly check: (item: CheckedItem) => void;
  readonly prepare: (desk: WritingBoard) => Promise<void>;
  readonly write: (intent: WriteIntent) => void;
  /** Writes in an object from elsewhere on the page. */
  readonly writeAt: (object: BoardObject, field: string, host: WritingHost) => void;
  readonly end: () => void;
  /** Forgets a wish to write that came before the field was loaded. Says whether there was one. */
  readonly takeBack: () => boolean;
  /** The next character belongs to the chosen object again, for example after its colour changed. */
  readonly resume: () => void;
  /** Whether the next character continues the text of the chosen object. */
  readonly isReady: () => boolean;
  /** Writes a character that the board has kept back until it was clear what it means. */
  readonly insert: (text: string) => void;
  /** Back into the open field after something else had the focus, or its place has changed. */
  readonly refocus: () => void;
  /** Back into the open field if nothing else has the focus. Says whether the field has it now. */
  readonly regainFocus: () => boolean;
  readonly changed: (ids: ReadonlySet<Id>) => void;
  readonly revertText: (phase: Id, direction: 'undo' | 'redo') => void;
  /** Goes on in a new note. Says whether the last one stays with its text. */
  readonly moveOn: (own: Id) => boolean;
  readonly next: () => void;
  readonly leave: () => void;
  /** Saves at once what has been typed a moment ago. */
  readonly save: () => void;
  /** To be called before anything else changes while the field stays open, so that undo keeps the order. */
  readonly beginStep: () => void;
  readonly close: () => void;
}
