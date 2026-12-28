import type { TextFrame, WritingSession } from '@zukumi/engine';
import { limits } from '@zukumi/model';
import { layOver } from './frame-style';
import { alignmentOf, plainContent } from './start-text';
import { caretStep, lookKey, marksAll, plainEdgeKey, type WritingKey } from './writing-keys';

export interface StartFieldOptions {
  /** Element that lies exactly over the canvas. */
  readonly parent: HTMLElement;
  /** `null` for a text that is not empty or not on the canvas. Only the full field can show that. */
  readonly writing: WritingSession | null;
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
  | { readonly type: 'text'; readonly text: string };

export interface StartedText {
  readonly text: string;
  /** Characters of the text, equal without a selection. */
  readonly anchor: number;
  readonly head: number;
  readonly held: readonly HeldInput[];
}

export interface StartField {
  readonly hasFocus: boolean;
  /** All characters so far, also in the middle of a composition. */
  readonly written: string;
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

class PlainFields implements StartField {
  readonly #options: StartFieldOptions;
  readonly #field = document.createElement('textarea');
  /** For everything that has no place in the first field. */
  readonly #later = document.createElement('textarea');
  readonly #held: HeldInput[] = [];
  readonly #stopFollowing: (() => void) | undefined;
  #isComposing = false;

  constructor(options: StartFieldOptions) {
    this.#options = options;
    const { parent, writing } = options;
    const [field, later] = [this.#field, this.#later];
    field.className = 'writing-field starting';
    field.spellcheck = true;
    field.maxLength = limits.textCharactersWhileWriting;
    later.className = 'sr-only';
    this.#listenTo(field);
    this.#listenTo(later);
    const place = (frame: TextFrame): void => {
      layOver(field, frame);
      field.style.textAlign = alignmentOf(frame.lines, frame.width);
      field.lang = frame.language;
      field.dir = frame.lines[0]?.direction ?? 'auto';
    };
    field.addEventListener('input', () => {
      if (writing !== null) place(writing.setContent(plainContent(field.value)));
    });
    if (writing !== null) place(writing.frame);
    this.#stopFollowing = writing?.onFrame(place);
    parent.append(writing === null ? later : field);
  }

  get hasFocus(): boolean {
    return document.activeElement === this.#field || document.activeElement === this.#later;
  }

  get written(): string {
    const texts = this.#heldSoFar().map((input) => (input.type === 'text' ? input.text : ''));
    return [this.#field.value, ...texts].join('');
  }

  readonly focus = (): void => {
    // Once something has been held back, everything else comes after it.
    (this.#later.isConnected ? this.#later : this.#field).focus({ preventScroll: true });
  };

  readonly rest = (): void => {
    this.#field.classList.add('waiting');
  };

  readonly take = (): StartedText | null => {
    if (this.#isComposing) return null;
    const { value: text, selectionStart, selectionEnd, selectionDirection } = this.#field;
    const isBackward = selectionDirection === 'backward';
    return {
      text,
      anchor: isBackward ? selectionEnd : selectionStart,
      head: isBackward ? selectionStart : selectionEnd,
      held: this.#heldSoFar(),
    };
  };

  readonly close = (): void => {
    this.#stopFollowing?.();
    this.#field.remove();
    this.#later.remove();
  };

  #listenTo(element: HTMLTextAreaElement): void {
    element.setAttribute('aria-label', this.#options.label);
    element.addEventListener('keydown', (event) => {
      this.#onKeydown(event);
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
    return text === '' ? [...this.#held] : [...this.#held, { type: 'text', text }];
  }

  #hold(input: HeldInput): void {
    this.#held.splice(0, this.#held.length, ...this.#heldSoFar(), input);
    this.#later.value = '';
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
