import type { Id } from '@zukumi/model';
import type { PeopleOnBoard, PersonRef } from '@zukumi/model/service';

export interface PeopleSource {
  load: () => Promise<PeopleOnBoard>;
  /** Names have arrived that were missing before. */
  changed: () => void;
}

/** Knows the people of a board by their account. Asks for them only when a name is missing. */
export class NamedPeople {
  readonly #source: PeopleSource;
  readonly #people = new Map<Id, PersonRef>();
  /** Accounts the server has been asked about, so that an unknown one is no endless question. */
  readonly #asked = new Set<Id>();
  #last: PeopleOnBoard = { people: [], assignable: [] };

  constructor(source: PeopleSource) {
    this.#source = source;
  }

  find(account: Id): PersonRef | null {
    const person = this.#people.get(account) ?? null;
    if (person === null && !this.#asked.has(account)) void this.#ask(account);
    return person;
  }

  /** Everybody whose name has arrived. */
  get known(): Iterable<PersonRef> {
    return this.#people.values();
  }

  /** Everybody as of the last answer, empty before the first one. */
  get last(): PeopleOnBoard {
    return this.#last;
  }

  /** Everybody as of now. */
  async all(): Promise<PeopleOnBoard> {
    const onBoard = await this.#source.load();
    this.#last = onBoard;
    for (const person of onBoard.people) this.#people.set(person.id, person);
    return onBoard;
  }

  async #ask(account: Id): Promise<void> {
    this.#asked.add(account);
    try {
      await this.all();
      if (this.#people.has(account)) this.#source.changed();
    } catch {
      // The board works without the name. The next picture asks again.
      this.#asked.delete(account);
    }
  }
}
