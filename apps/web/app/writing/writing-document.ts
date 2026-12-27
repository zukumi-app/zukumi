/// <reference lib="esnext.typedarrays" />
import type { Base64, Id, OwnText, RichText, TextField } from '@zukumi/model';
import {
  applyTextUpdate,
  basisOf,
  openTextDoc,
  readRichText,
  textFragment,
} from '@zukumi/model/text';
import * as Y from 'yjs';
import { typing } from './shared-text';

/** Marks changes that come from the board instead of the person. */
const fromBoard = Symbol('board');

export interface WritingPlace {
  readonly object: Id;
  readonly field: string;
}

/**
 * The text of one field while a person writes in it, from opening to leaving. Remembers the whole
 * phase as a single step, so that it can be taken back after the field is closed.
 */
export class WritingDocument {
  readonly place: WritingPlace;
  readonly generation: Id;
  readonly phase: Id;
  readonly fragment: Y.XmlFragment;
  /** Takes back single inputs while the field is open. */
  readonly inputs: Y.UndoManager;
  readonly #doc: Y.Doc;
  readonly #whole: Y.UndoManager;
  #updates: Uint8Array[] = [];
  #receivedState: Base64;
  /** Updates behind the state that are already part of the text. */
  #receivedTail: ReadonlySet<Base64>;
  #hasChanged = false;

  constructor(place: WritingPlace, text: TextField, phase: Id, onLocalChange: () => void) {
    this.place = place;
    this.generation = text.generation;
    this.phase = phase;
    this.#doc = openTextDoc(text);
    this.fragment = textFragment(this.#doc);
    this.#receivedState = text.state;
    this.#receivedTail = new Set(text.tail);
    this.inputs = new Y.UndoManager(this.fragment, {
      trackedOrigins: new Set<unknown>([typing]),
      deleteFilter: isCharacters,
    });
    this.#whole = new Y.UndoManager(this.fragment, {
      // What is taken back in the field already is found again without following it.
      trackedOrigins: new Set<unknown>([typing]),
      captureTimeout: Number.POSITIVE_INFINITY,
      deleteFilter: isCharacters,
    });
    this.#doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === fromBoard) return;
      this.#updates.push(update);
      this.#hasChanged = true;
      onLocalChange();
    });
  }

  get content(): RichText {
    return readRichText(this.#doc);
  }

  /** The text as the browser keeps it until the server has it. */
  get ownText(): OwnText {
    return { ...this.place, content: this.content, basis: basisOf(this.#doc) };
  }

  /** Whether the person has written anything, so that there is a step to take back. */
  get hasChanged(): boolean {
    return this.#hasChanged;
  }

  /** Everything written since the last call as one update, `null` if there is nothing. */
  takeUpdate(): Base64 | null {
    if (this.#updates.length === 0) return null;
    const update = Y.mergeUpdates(this.#updates).toBase64();
    this.#updates = [];
    return update;
  }

  /** Whether something has been written since the last update was taken. */
  get hasUnsent(): boolean {
    return this.#updates.length > 0;
  }

  /**
   * Takes over what the board knows. Own changes are part of it and change nothing. Changes of others
   * can appear ahead of own ones that wait for the server, so the place in the tail says nothing.
   * Returns whether someone has replaced the text as a whole, and with it what was not sent yet.
   */
  receive({ state, tail = [] }: TextField): boolean {
    const before = this.fragment.toArray();
    const news =
      state === this.#receivedState
        ? tail.filter((update) => !this.#receivedTail.has(update))
        : [state, ...tail];
    this.#receivedState = state;
    this.#receivedTail = new Set(tail);
    for (const update of news) applyTextUpdate(this.#doc, Uint8Array.fromBase64(update), fromBoard);
    const after = new Set(this.fragment.toArray());
    return before.some((paragraph) => !after.has(paragraph));
  }

  /** Takes in a change the person has made without a field, so that it can be taken back. */
  change(update: Base64): void {
    applyTextUpdate(this.#doc, Uint8Array.fromBase64(update), typing);
  }

  /** Takes the whole phase back or repeats it. Text of others stays. */
  revert(direction: 'undo' | 'redo'): Base64 | null {
    if (direction === 'undo') this.#whole.undo();
    else this.#whole.redo();
    return this.takeUpdate();
  }
}

/** Undo takes back characters, never what holds them, because others may have written in it. */
function isCharacters({ content }: Y.Item): boolean {
  return !(content instanceof Y.ContentType);
}
