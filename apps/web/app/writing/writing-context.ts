import type { BoardObject, Id } from '@zukumi/model';
import type { ComputedRef, ShallowRef } from 'vue';
import type { BegunText } from './begun-texts';
import type { EarlyWriting, WriteIntent } from './early-writing';
import type { TextFormat } from './text-field';
import type { WritingDesk } from './writing-desk';
import type { WritingSurroundings } from './writing-surroundings';
import type { OpenField, WritingBoard } from './writing-contract';

/** What all parts of writing share while a board is open. */
export interface WritingContext {
  readonly surroundings: WritingSurroundings;
  readonly object: ShallowRef<Id | null>;
  readonly format: ShallowRef<TextFormat | null>;
  /** Id of the note that lies ready on an empty board. */
  readonly invitation: ShallowRef<Id | null>;
  /** The one object whose text goes on with the next character. */
  readonly candidate: ComputedRef<Id | null>;
  desk: WritingBoard | null;
  writing: WritingDesk | null;
  /** Opens the full field in an element of the page, once it has loaded. */
  openIn: ((parent: HTMLElement) => OpenField) | null;
  /** Until the full field has loaded. */
  early: EarlyWriting | null;
  /** Left by a reload, until the full field puts it on the board. */
  begun: readonly BegunText[];
  /** On the board, but not stored there yet, so a reload still needs them. */
  handed: readonly BegunText[];
  /** Asked for before there was a place to write in. */
  wish: WriteIntent | null;
}

export function objectOnBoard({ desk }: WritingContext, id: Id): BoardObject | undefined {
  return desk?.session?.view.get(id);
}
