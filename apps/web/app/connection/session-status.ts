import type { BoardClient, Right } from '@zukumi/model';
import type { HiddenWriting } from '../rounds/hidden-writing';
import type { ConnectionState } from './live-connection';
import { offlineAfter, saveStatus } from './save-status';
import type { SessionState } from './session-contract';

export interface StatusPorts {
  readonly client: Pick<BoardClient, 'pending' | 'unreadable'>;
  readonly hidden: () => Pick<HiddenWriting, 'waiting' | 'waitingSince'> | null;
  readonly isLive: () => boolean;
  readonly changed: (state: SessionState) => void;
}

/** What the page shows about the connection, and what is not saved yet. */
export class SessionStatus {
  state: SessionState;
  readonly #ports: StatusPorts;
  #isStopped = false;
  /** Wait for the server, because the browser could not store something. */
  readonly #unconfirmed: ((value: undefined) => void)[] = [];
  #lostAt: number | null = null;
  #wasOffline = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** When the oldest character was typed that is no change yet. */
  #unsentSince: number | null = null;
  /** When the changes were begun that are still being put together. */
  readonly #preparing = new Set<{ readonly since: number }>();

  constructor(ports: StatusPorts, right: Right, connection: ConnectionState) {
    this.#ports = ports;
    this.state = {
      connection,
      status: 'saved',
      waitingObjects: 0,
      unreadable: 0,
      right,
      people: [],
      keptTexts: [],
      overruled: [],
      undecided: [],
      lateNotes: [],
    };
  }

  /** From now on the board is there without a connection. */
  begin(): void {
    this.#lostAt = Date.now();
  }

  connected(connection: ConnectionState): void {
    this.#lostAt = null;
    this.update({ connection });
  }

  disconnected(connection: ConnectionState): void {
    const isSilent = connection.type === 'waiting' && connection.isSilent === true;
    // The silence was longer than a short gap, so the person learns of it at once.
    this.#lostAt ??= Date.now() - (isSilent ? offlineAfter : 0);
    this.update({ connection });
  }

  markUnsent(isUnsent: boolean): void {
    if ((this.#unsentSince !== null) === isUnsent) return;
    this.#unsentSince = isUnsent ? Date.now() : null;
    this.update({});
  }

  async prepare(work: Promise<void>): Promise<void> {
    const change = { since: Date.now() };
    this.#preparing.add(change);
    this.update({});
    try {
      await work;
    } finally {
      this.#preparing.delete(change);
      if (!this.#isStopped) this.update({});
    }
  }

  /** Resolves once the server has confirmed everything. */
  whenConfirmed(): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    if (this.state.waitingObjects === 0) resolve(undefined);
    else this.#unconfirmed.push(resolve);
    return promise;
  }

  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#timer);
  }

  update(change: Partial<SessionState>): void {
    clearTimeout(this.#timer);
    const now = Date.now();
    const { status, nextChange } = this.#saving(now);
    this.state = {
      ...this.state,
      ...change,
      status,
      waitingObjects: this.#countWaiting(),
      unreadable: this.#ports.client.unreadable,
    };
    if (this.state.waitingObjects === 0) {
      for (const goOn of this.#unconfirmed.splice(0)) goOn(undefined);
    }
    this.#ports.changed(this.state);
    if (nextChange !== null) {
      this.#timer = setTimeout(() => {
        this.update({});
      }, nextChange - now);
    }
  }

  #saving(now: number): ReturnType<typeof saveStatus> {
    const waitingSince = this.#waitingSince();
    const isLive = this.#ports.isLive();
    if (this.#lostAt !== null && now >= this.#lostAt + offlineAfter) this.#wasOffline = true;
    if (isLive && waitingSince === null) this.#wasOffline = false;
    return saveStatus(
      { isLive, lostAt: this.#lostAt, waitingSince, wasOffline: this.#wasOffline },
      now,
    );
  }

  #waitingSince(): number | null {
    const since = [
      this.#ports.client.pending[0]?.createdAt ?? null,
      this.#ports.hidden()?.waitingSince ?? null,
      this.#unsentSince,
      ...[...this.#preparing].map((change) => change.since),
    ].filter((time) => time !== null);
    return since.length === 0 ? null : Math.min(...since);
  }

  #countWaiting(): number {
    const objects = this.#ports.client.pending.flatMap(({ transaction }) =>
      transaction.operations.map(({ object }) => object),
    );
    return new Set([...objects, ...(this.#ports.hidden()?.waiting ?? [])]).size;
  }
}
