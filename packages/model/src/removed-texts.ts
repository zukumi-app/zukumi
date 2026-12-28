import type { Id } from './base.ts';
import type { TextField } from './rich-text.ts';

type ByField = Map<string, TextField>;

/**
 * Texts that have left their objects together with an entry. They are looked up by entry, because a
 * transaction may bring one back with every operation.
 */
export class RemovedTexts {
  /** Those of this transaction, by `<object>/<field>`. */
  readonly added = new Map<string, TextField>();
  readonly #before: ReadonlyMap<string, TextField>;
  /** By object and entry. Null until somebody asks. */
  #byEntry: Map<string, ByField> | null = null;

  constructor(before: ReadonlyMap<string, TextField>) {
    this.#before = before;
  }

  add(object: Id, field: string, text: TextField): void {
    this.added.set(`${object}/${field}`, text);
    if (this.#byEntry !== null) note(this.#byEntry, object, field, text);
  }

  /** The text is back at its object. */
  forget(object: Id, field: string): void {
    this.added.delete(`${object}/${field}`);
  }

  /** The latest text of every field that belongs to one of the entries, for example of all cells of a row. */
  of(object: Id, entries: readonly Id[]): ByField {
    this.#byEntry ??= this.#sorted();
    const byEntry = this.#byEntry;
    return new Map(entries.flatMap((entry) => [...(byEntry.get(`${object}/${entry}`) ?? [])]));
  }

  #sorted(): Map<string, ByField> {
    const byEntry = new Map<string, ByField>();
    for (const texts of [this.#before, this.added]) {
      for (const [place, text] of texts) {
        const end = place.indexOf('/');
        note(byEntry, place.slice(0, end), place.slice(end + 1), text);
      }
    }
    return byEntry;
  }
}

/** A cell belongs to its row and to its column. */
function note(byEntry: Map<string, ByField>, object: Id, field: string, text: TextField): void {
  for (const entry of field.split('/').slice(1)) {
    const key = `${object}/${entry}`;
    const texts = byEntry.get(key) ?? new Map<string, TextField>();
    byEntry.set(key, texts.set(field, text));
  }
}
