import type { Id } from '@zukumi/model';
import type { HiddenResult } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';
import type { Connection } from '../live/connection.ts';
import type { HiddenNotes } from './hidden-notes.ts';
import { ownerIn } from './owner.ts';
import type { StoredRound } from './round-store.ts';

type Versions = ReadonlyMap<Id, number>;

/** Which of its own notes a tab has, never their contents. */
interface Tab {
  /** Grows with every answer and every list, because a list read before then may lack something. */
  readonly changes: number;
  /** Nothing is compared before the first list. */
  readonly isGreeted: boolean;
  readonly round: Id | null;
  /** `null` if the tab needs a list in any case. */
  readonly versions: Versions | null;
}

export interface OwnNotesContext {
  readonly database: Database;
  readonly notes: HiddenNotes;
}

const noVersions: Versions = new Map();

/** Gives all tabs of a person, or in anonymous rounds of a session, the same hidden notes. */
export class OwnNotes {
  private readonly tabs = new Map<Connection, Tab>();
  private readonly context: OwnNotesContext;

  constructor(context: OwnNotesContext) {
    this.context = context;
  }

  async greet(connection: Connection, round: StoredRound | null): Promise<void> {
    if (connection.phase === 'ended') return;
    this.tabs.set(connection, { changes: 0, isGreeted: false, round: null, versions: noVersions });
    if (round !== null) await this.tell(round, [connection]);
    this.change(connection, { isGreeted: true });
  }

  /** Has to be called before the answer is sent. */
  answered(connection: Connection, round: Id, note: HiddenResult, isDeleted: boolean): void {
    const tab = this.tabs.get(connection);
    if (tab === undefined) return;
    const changes = tab.changes + 1;
    const known = versionsIn(tab, round);
    if (note.status !== 'saved' || known === null) {
      this.change(connection, { changes });
      return;
    }
    const versions = new Map(known);
    if (isDeleted) versions.delete(note.id);
    else versions.set(note.id, note.version);
    this.change(connection, { changes, round, versions });
  }

  /** Whoever cannot get a list right now gets one with the next comparison. */
  async tell(round: StoredRound, connections: readonly Connection[]): Promise<void> {
    for (const connection of connections) {
      this.change(connection, { round: round.id, versions: null });
    }
    await Promise.all(connections.map((connection) => this.send(round, connection)));
  }

  /** Finds what the owner has written on another instance. */
  async compare(round: StoredRound, connections: Iterable<Connection>): Promise<void> {
    const candidates = [...connections].flatMap((connection) => {
      const tab = this.tabs.get(connection);
      if (connection.phase !== 'live' || tab?.isGreeted !== true) return [];
      return [{ connection, tab, owner: ownerIn(round, connection.session) }];
    });
    if (candidates.length === 0) return;
    const stored = await this.stored(
      round,
      candidates.map(({ owner }) => owner),
    );
    if (stored === null) return;
    const behind = candidates.filter(({ connection, tab, owner }) => {
      const versions = stored.get(owner.toString('hex')) ?? noVersions;
      return this.tabs.get(connection) === tab && !isSame(versionsIn(tab, round.id), versions);
    });
    await Promise.all(behind.map(({ connection }) => this.send(round, connection)));
  }

  left(connection: Connection): void {
    this.tabs.delete(connection);
  }

  close(): void {
    this.tabs.clear();
  }

  /** A revealed round has no hidden notes left, and an empty list would take them from the board. */
  private async send(round: StoredRound, connection: Connection): Promise<void> {
    const before = this.tabs.get(connection);
    const { notes } = this.context;
    const isDone = await notes.isDone(round, connection.session);
    const own = await notes.ownOf(round, connection.session);
    const tab = this.tabs.get(connection);
    if (own === null || tab === undefined || tab.changes !== before?.changes) return;
    connection.send({ type: 'own_hidden_notes', round: round.id, notes: own, isDone });
    this.change(connection, {
      changes: tab.changes + 1,
      round: round.id,
      versions: new Map(own.map(({ id, version }) => [id, version])),
    });
  }

  private change(connection: Connection, change: Partial<Tab>): void {
    const tab = this.tabs.get(connection);
    if (tab !== undefined) this.tabs.set(connection, { ...tab, ...change });
  }

  /** By owner. `null` once the round is revealed. */
  private async stored(
    round: StoredRound,
    owners: readonly Buffer[],
  ): Promise<ReadonlyMap<string, Versions> | null> {
    const rows = await this.context.database
      .selectFrom('round')
      .leftJoin('hidden_note as note', (join) =>
        join
          .onRef('note.round_id', '=', 'round.id')
          .on('note.owner', 'in', owners)
          .on('note.content', 'is not', null),
      )
      .select(['note.owner', 'note.id', 'note.version'])
      .where('round.id', '=', round.id)
      .where('round.shown_at', 'is', null)
      .execute();
    if (rows.length === 0) return null;
    const found = new Map<string, Map<Id, number>>();
    for (const { owner, id, version } of rows) {
      if (owner === null || id === null || version === null) continue;
      const key = owner.toString('hex');
      found.set(key, (found.get(key) ?? new Map<Id, number>()).set(id, version));
    }
    return found;
  }
}

/** A tab knows nothing of a round that began after its last list. */
function versionsIn(tab: Tab, round: Id): Versions | null {
  return tab.round === round ? tab.versions : noVersions;
}

/** Tabs of the same owner on this instance. */
export function othersOf(
  round: StoredRound,
  connection: Connection,
  connections: Iterable<Connection>,
): readonly Connection[] {
  const owner = ownerIn(round, connection.session);
  return [...connections].filter(
    (other) =>
      other !== connection && other.phase === 'live' && ownerIn(round, other.session).equals(owner),
  );
}

function isSame(known: Versions | null, stored: Versions): boolean {
  return (
    known?.size === stored.size && [...stored].every(([id, version]) => known.get(id) === version)
  );
}
