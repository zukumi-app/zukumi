import type { Point } from '@zukumi/model';
import type { ShallowRef } from 'vue';
import { linkIn } from '../kinds/link_card/link-address';
import { linkContent } from '../kinds/plain-content';
import type { Adder, InsertingSurroundings } from './adder';
import { isOffered } from './building-blocks';
import type { ListInsertion, ListTarget } from './list-insertion';
import type { NoteRows } from './note-rows';

/** Breaks around every line, so that no line is found within a longer one. */
const wholeLines = (text: string): string =>
  `\n${text.replaceAll(/\r\n?/g, '\n').replaceAll(/^\n+|\n+$/g, '')}\n`;

/** Lines that become notes or a table, and text from other programs. */
export class Lists {
  readonly #surroundings: InsertingSurroundings;
  readonly #adder: Adder;
  readonly #text: ShallowRef<string | null>;
  #insertion: ListInsertion | null = null;
  /** What is in the panel. It is offered again as long as nothing has been made of it. */
  #typed = '';

  constructor(surroundings: InsertingSurroundings, adder: Adder, text: ShallowRef<string | null>) {
    this.#surroundings = surroundings;
    this.#adder = adder;
    this.#text = text;
  }

  async preview(rows: NoteRows, target: ListTarget): Promise<void> {
    const opened = await this.#open();
    if (this.#text.value !== null) opened.preview(rows, target);
  }

  open(): void {
    this.#text.value = this.#typed;
  }

  remember(text: string): void {
    this.#typed = text;
  }

  async confirm(): Promise<void> {
    await this.#adder.prepare(this.#open().then((opened) => opened.confirm()));
    this.#typed = '';
    this.close();
  }

  close(): void {
    if (this.#text.value === null) return;
    this.#insertion?.giveUp();
    this.#text.value = null;
    this.#surroundings.board()?.engine.focus();
  }

  /** Closes the panel unless something is in it. */
  leave(): void {
    if (this.#typed.trim() === '') this.close();
  }

  async paste(text: string, at: Point): Promise<void> {
    const url = isOffered('link_card') ? linkIn(text) : null;
    if (url !== null) {
      await this.#adder.add(linkContent(url), { middle: at });
      return;
    }
    const { noteRows } = await this.#adder.loadTools();
    const [first, ...others] = noteRows(text).flat();
    if (first === undefined) return;
    if (others.length > 0) {
      this.#take(text);
      this.open();
      return;
    }
    const [opened] = await Promise.all([this.#open(), this.#adder.loadFormat()]);
    await opened.addAt(first, at);
  }

  /** What is typed already stays. Lines pasted once more are not wanted twice. */
  #take(text: string): void {
    if (this.#typed.trim() === '') this.#typed = text;
    else if (!wholeLines(this.#typed).includes(wholeLines(text)))
      this.#typed = `${this.#typed.trimEnd()}\n${text}`;
  }

  async #open(): Promise<ListInsertion> {
    const { ListInsertion: Insertion } = await this.#adder.loadTools();
    const { board, templates } = this.#surroundings;
    this.#insertion ??= new Insertion({ board: () => board(), templates: () => templates() });
    return this.#insertion;
  }
}
