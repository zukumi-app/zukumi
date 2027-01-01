import { nextTick } from 'vue';
import { enter, insert, placeCaret, press, writeOnBoard } from './repeat-typing';
import { noteMove, sinceLastMove, type TypedAhead } from './typed-ahead';

const editable = 'input, textarea, [contenteditable="true"]';
/** Long enough for a panel to put the focus into its field, too short to be noticed otherwise. */
const patienceMs = 1_000;

export interface WaitingField {
  /** The panel is there, or nobody wants it any more. */
  arrived: () => void;
  /** Whether keys still go into the field. Escape and going elsewhere end that. */
  isOpen: () => boolean;
  /** Stops waiting and returns what has been typed. */
  takeBack: () => string;
}

interface Purpose {
  readonly label: string;
  readonly onEscape: 'forgets' | 'keeps';
  readonly isMeant: () => boolean;
}

/**
 * Takes the focus and everything a person types until the field for it has loaded, then hands it
 * over. An own field instead of listening to keys, because accents, input methods and the keyboard
 * of a tablet only work in one.
 */
export function waitForField(
  label: string,
  onEscape: 'forgets' | 'keeps' = 'forgets',
  /** Whether the field that has just opened is the one the person was typing for. */
  isMeant: () => boolean = () => true,
  typed = '',
): WaitingField {
  const stand = new StandIn({ label, onEscape, isMeant }, typed);
  return {
    arrived: () => {
      stand.arrive();
    },
    isOpen: () => stand.isOpen,
    takeBack: () => stand.takeBack(),
  };
}

class StandIn {
  readonly #before = document.activeElement;
  readonly #field = document.createElement('textarea');
  readonly #typed: TypedAhead = { field: this.#field, moves: [], start: 0, pressed: null };
  readonly #listening = new AbortController();
  readonly #purpose: Purpose;
  #hasArrived = false;
  #isGivingBack = false;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(purpose: Purpose, text: string) {
    this.#purpose = purpose;
    this.#field.className = 'sr-only';
    this.#field.value = text;
    this.#field.setAttribute('aria-label', purpose.label);
    this.#field.addEventListener('keydown', (event) => {
      this.#hear(event);
    });
    document.addEventListener(
      'focusin',
      ({ target }) => {
        this.#follow(target);
      },
      { signal: this.#listening.signal },
    );
    document.body.append(this.#field);
    this.#field.focus({ preventScroll: true });
  }

  get isOpen(): boolean {
    return this.#field.isConnected;
  }

  takeBack(): string {
    this.#leave();
    return this.#field.value;
  }

  arrive(): void {
    this.#hasArrived = true;
    this.#giveFocusBack();
    this.#timer = setTimeout(() => {
      this.#giveUp();
    }, patienceMs);
  }

  #leave(): void {
    this.#listening.abort();
    clearTimeout(this.#timer);
    this.#field.remove();
  }

  #hear(event: KeyboardEvent): void {
    event.stopPropagation();
    // The input method needs the key itself, for example to close its suggestions.
    if (event.isComposing) return;
    noteMove(this.#typed, event);
    const { key, ctrlKey, metaKey } = event;
    if (key === 'Tab') {
      event.preventDefault();
      insert('\t');
    }
    // Sends what has been typed, once there is somebody to do it.
    if (key === 'Enter' && (ctrlKey || metaKey)) {
      event.preventDefault();
      this.#typed.pressed = event;
    }
    if (key === 'Escape') {
      event.preventDefault();
      this.#escape(event);
    }
  }

  /** The keys belong to the page again at once, and the field closes as soon as it is there. */
  #escape(event: KeyboardEvent): void {
    this.#typed.pressed = event;
    if (this.#purpose.onEscape === 'forgets') {
      this.#field.value = '';
      this.#typed.moves.length = 0;
    }
    this.#field.remove();
    if (this.#before instanceof HTMLElement) this.#before.focus();
  }

  #follow(target: EventTarget | null): void {
    if (target === this.#field || this.#isGivingBack || !(target instanceof Element)) return;
    if (!this.#hasArrived) {
      // The person has gone to another field on their own, unless Escape has led there.
      if (this.#typed.pressed?.key !== 'Escape') this.#leave();
      return;
    }
    if (target.matches(editable)) this.#handOver(target);
    // A dialog may focus its close button before its field.
    else if (target.closest('[role=dialog]') === null) this.#leave();
  }

  #handOver(target: Element): void {
    const { value } = this.#field;
    const last = sinceLastMove(this.#typed);
    this.#leave();
    // In a field for one line Enter does something, and what comes after it may belong elsewhere.
    const end = target instanceof HTMLInputElement ? value.indexOf('\n') : -1;
    const first = end === -1 ? value : value.slice(0, end);
    const rest = end === -1 ? '' : value.slice(end + 1);
    if (end !== -1) this.#typed.pressed ??= enter;
    // After the panel has selected or placed whatever it wants to in its field.
    queueMicrotask(() => {
      if (!this.#purpose.isMeant()) return;
      const isPlain = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      void (isPlain ? this.#fill(target, first, rest) : writeOnBoard(this.#typed, last));
    });
  }

  async #fill(
    target: HTMLInputElement | HTMLTextAreaElement,
    first: string,
    rest: string,
  ): Promise<void> {
    const { moves } = this.#typed;
    const text = first.replaceAll('\t', '').replace(/\n+$/u, '');
    insert(text);
    if (moves.length > 0 && rest === '') placeCaret(target, this.#field, text.length);
    // The panel only learns about the text with its next update.
    await nextTick();
    // In a field for one line these choose from a list.
    if (target instanceof HTMLInputElement) {
      for (const { key } of moves) if (/Up|Down/u.test(key.key)) press(target, key);
    }
    if (this.#typed.pressed !== null) press(target, this.#typed.pressed);
    if (rest === '') return;
    const { label, onEscape, isMeant } = this.#purpose;
    waitForField(label, onEscape, isMeant, rest).arrived();
  }

  /** Whatever opens now remembers where the focus was, to lead back there one day. */
  #giveFocusBack(): void {
    const before = this.#before;
    if (document.activeElement !== this.#field || !(before instanceof HTMLElement)) return;
    this.#isGivingBack = true;
    before.focus({ preventScroll: true });
    this.#isGivingBack = false;
    queueMicrotask(() => {
      const isStillThere = this.#field.isConnected && document.activeElement === before;
      if (isStillThere) this.#field.focus({ preventScroll: true });
    });
  }

  /** Nothing else has opened, so the text belongs where the person has been all the time. */
  #giveUp(): void {
    const before = this.#before;
    const { value } = this.#field;
    const hadFocus = document.activeElement === this.#field;
    this.#leave();
    if (!hadFocus || !(before instanceof HTMLElement)) return;
    before.focus();
    if (before.matches(editable)) insert(value);
  }
}
