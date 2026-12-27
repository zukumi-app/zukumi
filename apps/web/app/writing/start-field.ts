import type { TextFrame, WritingSession } from '@zukumi/engine';
import { limits } from '@zukumi/model';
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
  keyOf(event: KeyboardEvent): WritingKey | null;
  /** Whether an arrow at the edge of the text leads to another field of the object. */
  goesOn(): boolean;
  /** Escape. The text stays where it is until somebody takes it. */
  left(): void;
  /** An input method has finished, so that the text can be taken now. */
  composed(): void;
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
  focus(): void;
  /** Leaves the pointer to the canvas. The text stays until somebody takes it. */
  rest(): void;
  /** `null` while an input method composes, because changing the field would end that. */
  take(): StartedText | null;
  close(): void;
}

export interface StartListener {
  /** Returns what has been pressed, or nothing if the person has gone elsewhere. */
  close(): readonly KeyboardEvent[];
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
  window.addEventListener('pointerdown', () => pressed.splice(0), options);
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
  const { parent, writing, label } = options;
  const field = document.createElement('textarea');
  /** For everything that has no place in the first field. */
  const later = document.createElement('textarea');
  const held: HeldInput[] = [];
  let isComposing = false;

  field.className = 'writing-field starting';
  field.spellcheck = true;
  field.maxLength = limits.textCharactersWhileWriting;
  later.className = 'sr-only';

  function place(frame: TextFrame): void {
    const { style } = field;
    style.transform = `matrix(${frame.matrix.join(',')})`;
    style.width = `${String(frame.width)}px`;
    style.height = `${String(frame.height)}px`;
    style.paddingTop = `${String(frame.offsetTop)}px`;
    style.fontSize = `${String(frame.fontSize)}px`;
    style.lineHeight = `${String(frame.lineHeight)}px`;
    style.color = frame.color;
    style.textAlign = alignmentOf(frame.lines, frame.width);
    field.lang = frame.language;
    field.dir = frame.lines[0]?.direction ?? 'auto';
  }

  /** What stands in the second field goes before whatever comes next. */
  function heldSoFar(): HeldInput[] {
    return later.value === '' ? [...held] : [...held, { type: 'text', text: later.value }];
  }

  function hold(input: HeldInput): void {
    held.splice(0, held.length, ...heldSoFar(), input);
    later.value = '';
    if (!later.isConnected) parent.append(later);
    later.focus({ preventScroll: true });
  }

  /** Whether only the full field can do what the key says. */
  function isForFullField(event: KeyboardEvent): boolean {
    if (lookKey(event) !== null || event.key === 'F6') return true;
    if (event.currentTarget === field) {
      return options.goesOn() && plainEdgeKey(event, field) !== null;
    }
    if (marksAll(event)) return true;
    const step = caretStep(event);
    return step !== null && !(step.erases && later.value !== '');
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const key = options.keyOf(event);
    if (key === null && !isForFullField(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'leave') options.left();
    else hold({ type: 'key', event });
  }

  for (const element of [field, later]) {
    element.setAttribute('aria-label', label);
    element.addEventListener('keydown', onKeydown);
    element.addEventListener('compositionstart', () => {
      isComposing = true;
    });
    element.addEventListener('compositionend', () => {
      isComposing = false;
      // The browser puts the composed text into the field first.
      setTimeout(options.composed);
    });
  }
  field.addEventListener('input', () => {
    if (writing !== null) place(writing.setContent(plainContent(field.value)));
  });

  if (writing !== null) place(writing.frame);
  const stopFollowing = writing?.onFrame(place);
  parent.append(writing === null ? later : field);

  return {
    get hasFocus() {
      return document.activeElement === field || document.activeElement === later;
    },
    get written() {
      const texts = heldSoFar().map((input) => (input.type === 'text' ? input.text : ''));
      return [field.value, ...texts].join('');
    },
    focus: () => {
      // Once something has been held back, everything else comes after it.
      (later.isConnected ? later : field).focus({ preventScroll: true });
    },
    rest: () => {
      field.classList.add('waiting');
    },
    take: () => {
      if (isComposing) return null;
      const { value: text, selectionStart, selectionEnd, selectionDirection } = field;
      const isBackward = selectionDirection === 'backward';
      return {
        text,
        anchor: isBackward ? selectionEnd : selectionStart,
        head: isBackward ? selectionStart : selectionEnd,
        held: heldSoFar(),
      };
    },
    close: () => {
      stopFollowing?.();
      field.remove();
      later.remove();
    },
  };
}
