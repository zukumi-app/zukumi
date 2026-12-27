import type { Entry, Id, Presence, PresentPerson, ServerMessage } from '@zukumi/model';

/** How long a finished drag stays visible while its entry is on the way. */
const longestWait = 1_000;

interface Waiting {
  readonly moving: NonNullable<Presence['moving']>;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Everyone else on the board. */
export class PresentPeople {
  readonly #people = new Map<Id, PresentPerson>();
  readonly #waiting = new Map<Id, Waiting>();
  readonly #changed: () => void;

  constructor(changed: () => void) {
    this.#changed = changed;
  }

  /** Without this a dragged object would jump back until its new place is saved. */
  get list(): PresentPerson[] {
    return [...this.#people.values()].map((person) => {
      const waiting = this.#waiting.get(person.connection);
      return waiting === undefined || person.presence.moving !== null
        ? person
        : { ...person, presence: { ...person.presence, moving: waiting.moving } };
    });
  }

  replace(people: readonly PresentPerson[]): void {
    for (const connection of this.#waiting.keys()) this.#stopWaiting(connection);
    this.#people.clear();
    for (const person of people) this.#people.set(person.connection, person);
    this.#changed();
  }

  update({ joined, changed, left }: Extract<ServerMessage, { type: 'presence' }>): void {
    for (const person of joined) this.#people.set(person.connection, person);
    for (const { connection, presence } of changed) {
      const person = this.#people.get(connection);
      if (person === undefined) continue;
      const { moving } = person.presence;
      if (moving !== null && presence.moving === null) this.#wait(connection, moving);
      this.#people.set(connection, { ...person, presence });
    }
    for (const connection of left) {
      this.#stopWaiting(connection);
      this.#people.delete(connection);
    }
    this.#changed();
  }

  /** The saved places have arrived. */
  receive(entries: readonly Entry[]): void {
    const objects = new Set(
      entries.flatMap(({ operations }) =>
        operations.flatMap((operation) => (operation.op === 'set' ? [operation.object] : [])),
      ),
    );
    for (const [connection, { moving }] of this.#waiting) {
      if (!moving.objects.some((id) => objects.has(id))) continue;
      this.#stopWaiting(connection);
      this.#changed();
    }
  }

  #wait(connection: Id, moving: Waiting['moving']): void {
    this.#stopWaiting(connection);
    const timer = setTimeout(() => {
      this.#waiting.delete(connection);
      this.#changed();
    }, longestWait);
    this.#waiting.set(connection, { moving, timer });
  }

  #stopWaiting(connection: Id): void {
    clearTimeout(this.#waiting.get(connection)?.timer);
    this.#waiting.delete(connection);
  }
}
