import type { TextFrame, WritingSession } from '@zukumi/engine';
import { limits } from '@zukumi/model';
import type { CarriedField } from '../first-sentence/carried';
import { layOver } from './frame-style';
import { alignmentOf, plainContent } from './start-text';
import { caretStep, lookKey, marksAll, plainEdgeKey, type WritingKey } from './writing-keys';

export interface StartFieldOptions {
  /** Element that lies exactly over the canvas. */
  readonly parent: HTMLElement;
  /** `null` for a text that is not empty or not on the canvas. Only the full field can show that. */
  readonly writing: WritingSession | null;
  /** A field somebody writes in already, which this one goes on with. */
  readonly carried?: CarriedField | null;
  /** Says to screen readers what is being written. */
  readonly label: string;
  /** Leads on to something else, `null` for everything that belongs to the text. */
  keyOf: (event: KeyboardEvent) => WritingKey | null;
  /** Whether an arrow at the edge of the text leads to another field of the object. */
  goesOn: () => boolean;
  /** Escape. The text stays where it is until somebody takes it. */
  left: () => void;
  /** An input method has finished, so that the text can be taken now. */
  composed: () => void;
}

/** What came after the text, in its order. */
export type HeldInput =
  /** Whatever only the full field understands. */
  | { readonly type: 'key'; readonly event: KeyboardEvent }
  | { readonly type: 'text'; readonly text: string; readonly isPasted?: true | undefined };

export interface StartedText {
  readonly text: string;
  /** Characters of the text, equal without a selection. */
  readonly anchor: number;
  readonly head: number;
  /** Something in it was not typed, so its signs mean nothing but themselves. */
  readonly isPasted?: true | undefined;
  readonly held: readonly HeldInput[];
}

export interface StartField {
  readonly hasFocus: boolean;
  /** Everything so far, also in the middle of a composition. */
  readonly soFar: StartedText;
  focus: () => void;
  /** Leaves the pointer to the canvas. The text stays until somebody takes it. */
  rest: () => void;
  /** `null` while an input method composes, because changing the field would end that. */
  take: () => StartedText | null;
  close: () => void;
}

export interface StartListener {
  /** Returns what has been pressed, or nothing if the person has gone elsewhere. */
  close: () => readonly KeyboardEvent[];
}

const aboutObject = ['Delete', 'Backspace', 'Enter', 'F2', 'F6', 'F10', 'ContextMenu'];
const isAboutObject = ({ key }: KeyboardEvent): boolean =>
  aboutObject.includes(key) || key.startsWith('Arrow');
const isOnCanvas = (): boolean =>
  (document.activeElement?.closest('[data-area=canvas]') ?? null) !== null;

/**
 * Holds back the keys for an object between the end of its text and its arrival on the board. All others
 * go their usual way, for example those for the tools.
 */
export function listenForObject(): StartListener {
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal } as const;
  const pressed: KeyboardEvent[] = [];
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || !isAboutObject(event) || !isOnCanvas()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pressed.push(event);
    },
    options,
  );
  // Whoever points at something means that from now on.
  window.addEventListener(
    'pointerdown',
    () => {
      pressed.length = 0;
    },
    options,
  );
  return {
    close: () => {
      listening.abort();
      return isOnCanvas() ? pressed : [];
    },
  };
}

/**
 * A plain field for the first characters of a text, while the full one is still loading. It is a
 * field like any other, so accents, input methods and screen readers work from the start.
 */
export function openStartField(options: StartFieldOptions): StartField {
  return new PlainFields(options);
}

const startingClass = 'writing-field starting';

class PlainFields implements StartField {
  readonly #options: StartFieldOptions;
  readonly #field: HTMLTextAreaElement;
  /** For everything that has no place in the first field. */
  readonly #later = document.createElement('textarea');
  readonly #held: HeldInput[] = [];
  readonly #stopFollowing: (() => void) | undefined;
  /** A field that has come from elsewhere keeps its look and its place until it has one here. */
  #isLaid: boolean;
  readonly #pastedInto = new Set<HTMLTextAreaElement>();
  #isComposing = false;

  constructor(options: StartFieldOptions) {
    this.#options = options;
    const { parent, writing, carried = null } = options;
    this.#field = carried?.element ?? document.createElement('textarea');
    this.#isLaid = carried === null;
    this.#isComposing = carried?.isComposing === true;
    const [field, later] = [this.#field, this.#later];
    if (carried === null) field.className = startingClass;
    field.spellcheck = true;
    field.maxLength = limits.textCharactersWhileWriting;
    later.className = 'sr-only';
    this.#listenTo(field);
    this.#listenTo(later);
    if (writing !== null) this.#stopFollowing = this.#follow(writing);
    // A field in use never moves in the document, or it would lose the focus.
    if (carried === null) parent.append(writing === null ? later : field);
    else if (writing === null) this.#lay();
  }

  get hasFocus(): boolean {
    return document.activeElement === this.#field || document.activeElement === this.#later;
  }

  get soFar(): StartedText {
    const { value: text, selectionStart, selectionEnd, selectionDirection } = this.#field;
    const isBackward = selectionDirection === 'backward';
    return {
      text,
      anchor: isBackward ? selectionEnd : selectionStart,
      head: isBackward ? selectionStart : selectionEnd,
      ...(this.#pastedInto.has(this.#field) && { isPasted: true }),
      held: this.#heldSoFar(),
    };
  }

  readonly focus = (): void => {
    // Once something has been held back, everything else comes after it.
    (this.#later.isConnected ? this.#later : this.#field).focus({ preventScroll: true });
  };

  readonly rest = (): void => {
    this.#field.classList.add('waiting');
  };

  readonly take = (): StartedText | null => (this.#isComposing ? null : this.soFar);

  readonly close = (): void => {
    this.#stopFollowing?.();
    this.#options.carried?.close();
    this.#field.remove();
    this.#later.remove();
  };

  /** Keeps the field over its text on the canvas. */
  #follow(writing: WritingSession): () => void {
    const field = this.#field;
    const write = (): TextFrame => writing.setContent(plainContent(field.value));
    const place = (frame: TextFrame): void => {
      if (!this.#isLaid && !writing.isPlaced) return;
      this.#lay();
      layOver(field, frame);
      field.style.textAlign = alignmentOf(frame.lines, frame.width);
      field.lang = frame.language;
      field.dir = frame.lines[0]?.direction ?? 'auto';
    };
    field.addEventListener('input', () => {
      place(write());
    });
    place(this.#isLaid ? writing.frame : write());
    return writing.onFrame(place);
  }

  #lay(): void {
    if (this.#isLaid) return;
    this.#isLaid = true;
    this.#field.className = startingClass;
    this.#options.carried?.layOver(this.#options.parent);
  }

  #listenTo(element: HTMLTextAreaElement): void {
    element.setAttribute('aria-label', this.#options.label);
    element.addEventListener('keydown', (event) => {
      this.#onKeydown(event);
    });
    element.addEventListener('paste', () => {
      this.#pastedInto.add(element);
    });
    element.addEventListener('compositionstart', () => {
      this.#isComposing = true;
    });
    element.addEventListener('compositionend', () => {
      this.#isComposing = false;
      // The browser puts the composed text into the field first.
      setTimeout(this.#options.composed);
    });
  }

  /** What stands in the second field goes before whatever comes next. */
  #heldSoFar(): HeldInput[] {
    const { value: text } = this.#later;
    if (text === '') return [...this.#held];
    const isPasted = this.#pastedInto.has(this.#later);
    return [...this.#held, { type: 'text', text, ...(isPasted && { isPasted }) }];
  }

  #hold(input: HeldInput): void {
    this.#held.splice(0, this.#held.length, ...this.#heldSoFar(), input);
    this.#later.value = '';
    this.#pastedInto.delete(this.#later);
    if (!this.#later.isConnected) this.#options.parent.append(this.#later);
    this.#later.focus({ preventScroll: true });
  }

  /** Whether only the full field can do what the key says. */
  #isForFullField(event: KeyboardEvent): boolean {
    if (lookKey(event) !== null || event.key === 'F6') return true;
    if (event.currentTarget === this.#field) {
      return this.#options.goesOn() && plainEdgeKey(event, this.#field) !== null;
    }
    if (marksAll(event)) return true;
    const step = caretStep(event);
    return step !== null && !(step.erases && this.#later.value !== '');
  }

  #onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const key = this.#options.keyOf(event);
    if (key === null && !this.#isForFullField(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'leave') this.#options.left();
    else this.#hold({ type: 'key', event });
  }
}
