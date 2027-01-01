/// <reference lib="esnext.typedarrays" />
import {
  isSameValue,
  type Base64,
  type Id,
  type OwnText,
  type RichText,
  type TextField,
} from '@zukumi/model';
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

export interface NextPhase {
  readonly id: Id;
  readonly earlier: WritingDocument | null;
}

/**
 * The text of one field while a person writes in it, from opening to leaving. Remembers each phase as
 * a single step, so that it can be taken back after the field is closed.
 */
export class WritingDocument {
  readonly place: WritingPlace;
  readonly generation: Id;
  readonly fragment: Y.XmlFragment;
  /** Takes back single inputs while the field is open. */
  readonly inputs: Y.UndoManager;
  readonly #doc: Y.Doc;
  /** Everything typed in each phase, the current one last. */
  readonly #phases: { readonly id: Id; readonly whole: Y.UndoManager }[] = [];
  #updates: Uint8Array[] = [];
  #receivedState: Base64;
  /** Updates behind the state that are already part of the text. */
  #receivedTail: ReadonlySet<Base64>;
  #hasChanged = false;
  /** Another phase goes on in the same document. */
  #isLeft = false;

  /** With an earlier phase in the same field, undo can tell which characters are the same. */
  constructor(
    place: WritingPlace,
    text: TextField,
    phase: Id | NextPhase,
    onLocalChange: () => void,
  ) {
    const { id, earlier } = typeof phase === 'string' ? { id: phase, earlier: null } : phase;
    this.place = place;
    this.generation = text.generation;
    this.#doc = earlier?.handOn(text) ?? openTextDoc(text);
    this.fragment = textFragment(this.#doc);
    this.#receivedState = text.state;
    this.#receivedTail = new Set(text.tail);
    this.inputs = new Y.UndoManager(this.fragment, {
      trackedOrigins: new Set<unknown>([typing]),
      deleteFilter: isCharacters,
    });
    this.beginPhase(id);
    this.#doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === fromBoard || this.#isOfOtherPhase(origin)) return;
      this.#updates.push(update);
      this.#hasChanged = true;
      onLocalChange();
    });
  }

  get phase(): Id {
    const current = this.#phases.at(-1);
    if (current === undefined) throw new Error('No phase has begun');
    return current.id;
  }

  /** What is typed from now on is a step of its own for undo. The field notices nothing. */
  beginPhase(id: Id): void {
    this.#phases.at(-1)?.whole.trackedOrigins.delete(typing);
    const whole = new Y.UndoManager(this.fragment, {
      // What is taken back in the field already is found again without following it.
      trackedOrigins: new Set<unknown>([typing]),
      captureTimeout: Number.POSITIVE_INFINITY,
      deleteFilter: isCharacters,
    });
    this.#phases.push({ id, whole });
  }

  /**
   * Leaves the document to the next phase. `null` if it holds anything the board does not have, which
   * nobody could build on.
   */
  handOn(text: TextField): Y.Doc | null {
    if (this.hasUnsent || text.generation !== this.generation || this.receive(text)) return null;
    if (!isSameText(this.#doc, openTextDoc(text))) return null;
    this.#isLeft = true;
    this.inputs.destroy();
    this.#phases.at(-1)?.whole.trackedOrigins.delete(typing);
    this.#writeAnew();
    return this.#doc;
  }

  /** Phases share a document, but each hands over only its own changes. */
  #isOfOtherPhase(origin: unknown): boolean {
    if (origin === this.inputs || this.#phases.some(({ whole }) => whole === origin)) return false;
    return this.#isLeft || origin instanceof Y.UndoManager;
  }

  /** Nobody may learn from the shared text that two phases belong to the same person. */
  #writeAnew(): void {
    this.#doc.clientID = new Y.Doc().clientID;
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

  /** Stays in the shared text for good, so that it can be told later who has written there. */
  get writer(): number {
    return this.#doc.clientID;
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

  /**
   * Lets the field change the text as part of a step of the board, which then takes it back as well.
   * `null` if nothing has changed, or if the board does not know yet what was written before.
   */
  changeAside(change: () => void): { readonly update: Base64; readonly before: RichText } | null {
    const { content: before, hasUnsent } = this;
    const written = this.inputs.undoStack.length;
    if (hasUnsent) {
      change();
      return null;
    }
    this.beginPhase(crypto.randomUUID());
    change();
    this.beginPhase(crypto.randomUUID());
    this.inputs.undoStack.length = written;
    const update = this.takeUpdate();
    return update === null ? null : { update, before };
  }

  /** Takes a whole phase back or repeats it. Text of others stays. */
  revert(direction: 'undo' | 'redo', phase = this.phase): Base64 | null {
    const whole = this.#phases.find(({ id }) => id === phase)?.whole;
    this.#writeAnew();
    if (direction === 'undo') whole?.undo();
    else whole?.redo();
    this.#writeAnew();
    return this.takeUpdate();
  }
}

function isSameText(one: Y.Doc, other: Y.Doc): boolean {
  const [state, otherState] = [one, other].map((doc) => Y.encodeStateVector(doc).toBase64());
  return state === otherState && isSameValue(readRichText(one), readRichText(other));
}

/** Whether anything of this writer is part of the text, even if it has been deleted since. */
export function hasWritten(text: TextField, writer: number): boolean {
  return Y.getState(openTextDoc(text).store, writer) > 0;
}

/** Undo takes back characters, never what holds them, because others may have written in it. */
function isCharacters({ content }: Y.Item): boolean {
  return !(content instanceof Y.ContentType);
}
