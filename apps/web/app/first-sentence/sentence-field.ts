import { limits, type Id, type Point } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import type { WritingContext } from '~/writing/writing-context';
import type { WritingInvitation } from '~/writing/writing-invitation';
import { followName } from './board-name';
import type { CarriedField } from './carried';
import { forgetSentence, keepSentence, type KeptSentence } from './kept-sentence';
import { openOnBoard, type SettledNote } from './open-on-board';
import { fitText } from './text-size';

export interface SentenceOptions {
  readonly person: Id;
  readonly sentence: KeptSentence;
}

/** What the field says in the language of the page. */
export interface SentenceTexts {
  readonly question: string;
  /** Said to screen readers once the board has the text. */
  readonly ready: string;
}

const px = (value: number): string => `${String(value)}px`;

/**
 * The field for the first sentence. It hangs in the body and not in the page, because a field that
 * moves in the document loses the focus and whatever an input method is composing.
 */
export class SentenceField implements CarriedField {
  readonly element = document.createElement('textarea');
  readonly #cover = document.createElement('div');
  readonly #paper = document.createElement('div');
  readonly #options: SentenceOptions;
  readonly #listening = new AbortController();
  #sentence: KeptSentence;
  #isComposing = false;
  #ready = '';
  #corner: Point | null = null;

  constructor(options: SentenceOptions) {
    this.#options = options;
    this.#sentence = options.sentence;
    const { text, anchor, head } = options.sentence;
    this.#cover.className = 'first-sentence';
    this.#cover.style.setProperty('--first-note-scale', String(fullSize));
    this.#cover.hidden = true;
    this.#paper.className = 'paper';
    // Above the caret and not around it, as a placeholder in the middle would be.
    this.#paper.ariaHidden = 'true';
    this.#cover.role = 'region';
    this.element.value = text;
    this.element.maxLength = limits.textCharactersWhileWriting;
    this.element.spellcheck = true;
    // The page leads to it from the place of the note, not from the end of the document.
    this.element.tabIndex = -1;
    this.element.setSelectionRange(
      Math.min(anchor, head),
      Math.max(anchor, head),
      head < anchor ? 'backward' : 'forward',
    );
    this.#listen();
    this.#cover.append(this.#paper, this.element);
    document.body.append(this.#cover);
  }

  get sentence(): KeptSentence {
    return this.#sentence;
  }

  get isComposing(): boolean {
    return this.#isComposing;
  }

  isFor(person: Id, board: Id): boolean {
    return this.#options.person === person && this.#sentence.board?.id === board;
  }

  speak({ question, ready }: SentenceTexts): void {
    this.#paper.textContent = question;
    this.#cover.ariaLabel = question;
    this.element.ariaLabel = question;
    this.element.placeholder = question;
    this.#ready = ready;
  }

  /** Shows the note in this place of the page, with which it also scrolls. */
  show(place: DOMRect): void {
    this.#cover.hidden = false;
    // Whole pixels, because the board draws text only there.
    const { style } = this.#cover;
    style.left = px(Math.round(place.left + globalThis.scrollX));
    style.top = px(Math.round(place.top + globalThis.scrollY));
    this.#fit();
  }

  /** Stays where it is in the window while the page around it changes. */
  stay(): void {
    const { left, top } = this.#cover.getBoundingClientRect();
    this.#corner = { x: left, y: top };
    const { style } = this.#cover;
    style.position = 'fixed';
    style.left = px(left);
    style.top = px(top);
  }

  createdAs(board: NonNullable<KeptSentence['board']>): void {
    this.#sentence = { ...this.#sentence, board };
    this.#keep();
  }

  openOn(context: WritingContext, invitation: WritingInvitation): void {
    const note = openOnBoard(this, this.#corner, context, invitation);
    if (note === null) this.close();
    else this.#settle(note);
  }

  layOver(parent: HTMLElement): void {
    this.#listening.abort();
    const { left, top, width, height } = parent.getBoundingClientRect();
    this.#uncover({ x: left, y: top });
    this.#cover.className = 'first-sentence laid';
    this.#cover.role = null;
    this.#cover.ariaLabel = null;
    Object.assign(this.#cover.style, {
      ...{ position: 'fixed', left: px(left), top: px(top), width: px(width), height: px(height) },
    });
    this.#cover.hidden = false;
    this.element.placeholder = '';
    this.element.tabIndex = 0;
    this.element.removeAttribute('style');
  }

  close(): void {
    this.#listening.abort();
    this.#cover.remove();
  }

  /** The board keeps the text from now on. Only its name is missing. */
  #settle(note: SettledNote): void {
    const { person } = this.#options;
    const { board } = this.#sentence;
    announce(this.#ready);
    if (board === null) return;
    this.#sentence = { ...this.#sentence, note: note.id };
    this.#keep();
    followName({
      board,
      note,
      keep: (text) => {
        this.#sentence = { ...this.#sentence, text };
        this.#keep();
      },
      done: () => {
        forgetSentence(person);
      },
    });
  }

  /** The canvas draws its note with the next picture. Until then the paper stays under the words. */
  #uncover(origin: Point): void {
    if (this.#corner === null) {
      this.#paper.remove();
      return;
    }
    this.#paper.style.left = px(this.#corner.x - origin.x);
    this.#paper.style.top = px(this.#corner.y - origin.y);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.#paper.remove();
      });
    });
  }

  #listen(): void {
    const { signal } = this.#listening;
    const composing = (isComposing: boolean) => (): void => {
      this.#isComposing = isComposing;
    };
    this.element.addEventListener('compositionstart', composing(true), { signal });
    this.element.addEventListener('compositionend', composing(false), { signal });
    this.element.addEventListener(
      'input',
      () => {
        this.#write();
      },
      { signal },
    );
    // Whoever presses on the paper means the text.
    this.#cover.addEventListener(
      'pointerdown',
      (event) => {
        if (event.target === this.element) return;
        event.preventDefault();
        this.element.focus({ preventScroll: true });
      },
      { signal },
    );
  }

  #write(): void {
    const { value: text, selectionStart, selectionEnd, selectionDirection } = this.element;
    const isBackward = selectionDirection === 'backward';
    this.#sentence = {
      ...this.#sentence,
      text,
      anchor: isBackward ? selectionEnd : selectionStart,
      head: isBackward ? selectionStart : selectionEnd,
    };
    this.#keep();
    this.#fit();
  }

  /** Without a text, browsers would count the lines of the question, and the caret would stand too high. */
  #fit(): void {
    const { element } = this;
    fitText(element, () =>
      element.value === '' ? Number.parseFloat(element.style.lineHeight) : element.scrollHeight,
    );
  }

  #keep(): void {
    keepSentence(this.#options.person, this.#sentence);
  }
}
