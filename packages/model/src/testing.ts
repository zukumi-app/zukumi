import type { Id, Seq } from './base.ts';
import type { BoardDocument, BoardObject, BoardState } from './objects.ts';
import type { AcceptedResult, Entry } from './operations.ts';
import type { TextField } from './rich-text.ts';
import type { Right } from './rights.ts';
import type { TransactionRule } from './rules/rule.ts';
import type { ServerOperation } from './server-change.ts';
import type { Connection, SimulatedConnection, SimulatedPerson } from './simulated-connection.ts';
import { Instance, type SharedBoard } from './simulated-instance.ts';

export { exampleObject, exampleText, objectFromParts } from './example-object.ts';
export type { SimulatedConnection, SimulatedPerson };

/** One board on several server instances with a common database. */
export interface BoardSimulation {
  /** What the database holds. */
  readonly state: BoardState;
  readonly entries: readonly Entry[];
  readonly results: ReadonlyMap<Id, AcceptedResult>;
  /** Answer of the document route. */
  document: () => BoardDocument;
  connect: (instance: number, person: SimulatedPerson) => SimulatedConnection;
  /** An instance changes the board by itself and tells its browsers. */
  change: (instance: number, operations: readonly ServerOperation[], shownAt?: string) => Entry;
  /** The instance learns what others have saved and tells its browsers. */
  synchronise: (instance: number) => void;
  /** The instance fails and starts again: its connections and its memory are lost. */
  restart: (instance: number) => void;
  /** A right of `none` ends the connections of the account. */
  changeRight: (account: Id, right: Right) => void;
  /** What happens to a board after a backup has been restored. */
  startNewEpoch: () => void;
}

export interface SimulationOptions {
  now: () => number;
  newId: () => Id;
  instances?: number;
  /** Images stored for the board. */
  media?: ReadonlySet<Id>;
  /** Asked again for every transaction. */
  rules?: (actor: Id) => readonly TransactionRule[];
}

/** Server without network and database, with the same rules as the real one. */
export function createSimulation(options: SimulationOptions): BoardSimulation {
  return new Simulation(options);
}

const epochJump = 1_000_000;

class Simulation implements BoardSimulation, SharedBoard {
  readonly entries: Entry[] = [];
  readonly results = new Map<Id, AcceptedResult>();
  readonly deleted = new Map<Id, { seq: Seq; object: BoardObject }>();
  readonly rights = new Map<Id, Right>();
  readonly removedTexts = new Map<string, TextField>();
  state: BoardState;
  readonly #options: SimulationOptions;
  readonly #instances: Instance[];

  constructor(options: SimulationOptions) {
    this.#options = options;
    this.state = { epoch: options.newId(), seq: 0, objects: new Map() };
    this.#instances = Array.from({ length: options.instances ?? 2 }, () => new Instance(this));
  }

  get connections(): Connection[] {
    return this.#instances.flatMap((instance) => [...instance.connections]);
  }

  get media(): ReadonlySet<Id> {
    return this.#options.media ?? new Set();
  }

  rulesFor(actor: Id): readonly TransactionRule[] {
    return this.#options.rules?.(actor) ?? [];
  }

  get serverTime(): string {
    return new Date(this.#options.now()).toISOString();
  }

  document(): BoardDocument {
    const { epoch, seq, objects } = this.state;
    return copyOf({ epoch, seq, objects: [...objects.values()] });
  }

  connect(instance: number, person: SimulatedPerson): SimulatedConnection {
    if (!this.rights.has(person.account)) this.rights.set(person.account, person.right);
    return this.#instance(instance).connect(this.#options.newId(), person);
  }

  change(instance: number, operations: readonly ServerOperation[], shownAt?: string): Entry {
    return this.#instance(instance).change(this.#options.newId(), operations, shownAt);
  }

  synchronise(instance: number): void {
    this.#instance(instance).synchronise();
  }

  restart(instance: number): void {
    this.#instance(instance).restart();
  }

  changeRight(account: Id, right: Right): void {
    this.rights.set(account, right);
    for (const connection of this.connections) {
      if (connection.person.account !== account) continue;
      if (right === 'none') connection.sayBye('no_access');
      else connection.push({ type: 'access', right });
    }
  }

  startNewEpoch(): void {
    this.state = {
      epoch: this.#options.newId(),
      seq: this.state.seq + epochJump,
      objects: this.state.objects,
    };
    for (const instance of this.#instances) instance.reload();
  }

  save(
    state: BoardState,
    entry: Entry,
    result: AcceptedResult,
    deleted: readonly BoardObject[],
  ): void {
    this.state = state;
    this.entries.push(copyOf(entry));
    this.results.set(result.transaction, result);
    for (const operation of entry.operations) {
      if (operation.op === 'create') this.deleted.delete(operation.object.id);
    }
    for (const object of deleted) this.deleted.set(object.id, { seq: entry.seq, object });
  }

  entriesAfter(seq: Seq): Entry[] {
    return this.entries.filter((entry) => entry.seq > seq);
  }

  #instance(index: number): Instance {
    const instance = this.#instances[index];
    if (instance === undefined) throw new RangeError('There is no such instance');
    return instance;
  }
}

/** As if it had been stored and read again. */
function copyOf<T>(value: T): T {
  return structuredClone(value);
}
