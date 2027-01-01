import type { Id } from './base.ts';
import type { BoardClient } from './client/index.ts';
import type { OwnText } from './client/queue.ts';
import { propsOf, type BoardObject } from './objects.ts';
import type { HistoryOperation } from './operations.ts';
import type { RichText } from './rich-text.ts';
import type { PendingStep, Unsaved } from './values-before.ts';

/** Characters typed without leaving the field. The editor takes them back itself. */
export interface WritingPhase {
  object: Id;
  field: string;
  phase: Id;
}

/** A text changed in one go instead of being typed, for example by replacing a word everywhere. */
export interface TextChange {
  object: Id;
  field: string;
  before: RichText;
  after: RichText;
}

/** What goes along with a step, but is no part of the document, for example reactions. */
export interface Aside {
  undo: () => void;
  redo: () => void;
}

/** One gesture. Its operations carry no conditions, the history adds them when they are used. */
export interface HistoryStep {
  undo: HistoryOperation[];
  redo: HistoryOperation[];
  selectBefore: Id[];
  selectAfter: Id[];
  /** Steps of the same phase become one. */
  text?: WritingPhase;
  contents?: TextChange[];
  unsaved?: Unsaved;
  aside?: Aside;
}

export type HistoryAction =
  | {
      type: 'operations';
      /** Empty if there is nothing to do but to name the objects that stay. */
      operations: HistoryOperation[];
      /** What some texts shall contain. The update for that depends on the text format. */
      texts: OwnText[];
      select: Id[];
      /** What of it has no result yet. The board client waits for that and corrects the operations. */
      step?: PendingStep;
      /** Own objects that stay because someone else has worked on them. */
      keptObjects: Id[];
      /** Has to go the same way. */
      aside?: Aside;
    }
  | ({ type: 'text' } & WritingPhase);

export type HistoryView = Pick<BoardClient, 'get' | 'ids' | 'pending'>;

/** An entry of a collection that has never been there is as good as removed. */
export function valueOf(object: BoardObject, name: string): unknown {
  return propsOf(object)[name] ?? null;
}
