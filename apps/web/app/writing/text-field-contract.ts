import type { WritingSession } from '@zukumi/engine';
import type { Point, Rect } from '@zukumi/model';
import type { TextCommand, TextLook } from './text-commands';
import type { WritingDocument } from './writing-document';
import type { WritingKey } from './writing-keys';

export interface TextFieldOptions<Place = HTMLElement> {
  /** Element that lies exactly over the canvas. */
  readonly parent: Place;
  readonly document: WritingDocument;
  readonly writing: WritingSession;
  /** Says to screen readers what is being written. */
  readonly label: string;
  /**
   * Waits for the first character without showing that it does. Everything else the person presses
   * goes on to the board.
   */
  readonly isWaiting: boolean;
  /** Stands among other content of the page instead of over the canvas. */
  readonly isInFlow: boolean;
  /** The first character has arrived. */
  readonly onStart: () => void;
  /** Returns whether the key has done something. Otherwise the browser handles it. */
  readonly onKey: (key: WritingKey) => boolean;
  /** Something else is marked, it looks different, or it is at another place on the screen. */
  readonly onFormat: (format: TextFormat) => void;
  /** Items of a check list are done or open now. */
  readonly onChecked: (isDone: boolean) => void;
  /** The person wants to go on in the bar. */
  readonly onAsk: (wish: BarWish) => void;
  /** An input method has finished, so that changes from outside may be shown again. */
  readonly onComposed: () => void;
}

export interface TextFormat {
  readonly look: TextLook;
  /** Around the marked text, in pixels of the field's parent. `null` if nothing is marked. */
  readonly marked: Rect | null;
}

/** A link still needs its address, everything else begins with the first tool. */
export type BarWish = 'link' | 'tools';

export type Caret = 'start' | 'end' | Point;

export interface TextField {
  readonly isComposing: boolean;
  readonly focus: (caret: Caret) => void;
  /** Puts the caret there and leaves the focus where it is. */
  readonly place: (caret: Caret) => void;
  /** Takes the focus back with the caret where it was. */
  readonly refocus: () => void;
  /** Puts text in the place of the selection, in one step for undo. The caret counts from its start. */
  readonly write: (
    text: string,
    caret?: { readonly anchor: number; readonly head: number },
  ) => void;
  /** Types text that did not arrive in the field, character by character. */
  readonly type: (text: string) => void;
  /** Does what a key does that did not arrive in the field. */
  readonly press: (event: KeyboardEvent) => void;
  /** Writes at the caret what did not arrive as a key of the field. */
  readonly insert: (text: string) => void;
  readonly run: (command: TextCommand) => void;
  readonly destroy: () => void;
}
