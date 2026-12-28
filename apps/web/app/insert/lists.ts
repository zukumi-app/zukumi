import type { Point } from '@zukumi/model';
import type { ShallowRef } from 'vue';
import { linkIn } from '../kinds/link_card/link-address';
import { linkContent } from '../kinds/plain-content';
import type { Adder, InsertingSurroundings } from './adder';
import { isOffered } from './building-blocks';
import type { ListInsertion, ListTarget } from './list-insertion';
import type { NoteRows } from './note-rows';

/** Lines that become notes or a table, and text from other programs. */
export class Lists {
  readonly #surroundings: InsertingSurroundings;
  readonly #adder: Adder;
  readonly #text: ShallowRef<string | null>;
  #insertion: ListInsertion | null = null;

  constructor(surroundings: InsertingSurroundings, adder: Adder, text: ShallowRef<string | null>) {
    this.#surroundings = surroundings;
    this.#adder = adder;
    this.#text = text;
  }

  async preview(rows: NoteRows, target: ListTarget): Promise<void> {
    const opened = await this.#open();
    if (this.#text.value !== null) opened.preview(rows, target);
  }

  async confirm(): Promise<void> {
    await this.#adder.prepare(this.#open().then((opened) => opened.confirm()));
    this.close();
  }

  close(): void {
    if (this.#text.value === null) return;
    this.#insertion?.giveUp();
    this.#text.value = null;
    this.#surroundings.board()?.engine.focus();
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
      this.#text.value = text;
      return;
    }
    const [opened] = await Promise.all([this.#open(), this.#adder.loadFormat()]);
    await opened.addAt(first, at);
  }

  async #open(): Promise<ListInsertion> {
    const { ListInsertion: Insertion } = await this.#adder.loadTools();
    const { board, templates } = this.#surroundings;
    this.#insertion ??= new Insertion({ board: () => board(), templates: () => templates() });
    return this.#insertion;
  }
}
