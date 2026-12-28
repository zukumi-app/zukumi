import type { Id, PresentPerson, ServerMessage } from '@zukumi/model';

export type PresenceMessage = Extract<ServerMessage, { type: 'presence' }>;

/** Changes that have not been sent yet, by connection. */
export class Bundle {
  private readonly joined = new Set<Id>();
  private readonly changed = new Set<Id>();
  private readonly left = new Set<Id>();

  join(connection: Id): void {
    this.left.delete(connection);
    this.joined.add(connection);
  }

  change(connection: Id): void {
    this.changed.add(connection);
  }

  leave(connection: Id): void {
    this.left.add(connection);
  }

  /** Reads the latest state of everyone and starts over. `null` if nothing has happened. */
  take(people: ReadonlyMap<Id, PresentPerson>): Omit<PresenceMessage, 'type'> | null {
    const find = (connection: Id): PresentPerson[] => {
      const person = people.get(connection);
      return person === undefined ? [] : [person];
    };
    const joined = [...this.joined].flatMap(find);
    const changed = [...this.changed]
      .filter((connection) => !this.joined.has(connection))
      .flatMap(find)
      .map(({ connection, presence }) => ({ connection, presence }));
    const left = [...this.left];
    this.joined.clear();
    this.changed.clear();
    this.left.clear();
    return joined.length + changed.length + left.length > 0 ? { joined, changed, left } : null;
  }
}
