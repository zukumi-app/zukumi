import {
  joinOutcomes,
  type BoardClient,
  type Id,
  type SentOperation,
  type Outcome,
  type OwnText,
  type PendingStep,
} from '@zukumi/model';
import type { HiddenWriting } from '../rounds/hidden-writing';
import type { LiveConnection } from './live-connection';
import type { OwnPresence } from './own-presence';
import type { OwnSteps } from './own-steps';
import type { QueueChange } from './queue-storage';
import type { SafeKeeping } from './safe-keeping';
import type { SessionEvents, SessionPorts } from './session-contract';
import type { SessionStatus } from './session-status';
import { textsIn, transactionParts } from './transaction-parts';

export interface OwnChangesPorts extends Pick<SessionPorts, 'clock' | 'newId'> {
  readonly client: BoardClient;
  readonly connection: LiveConnection;
  readonly steps: OwnSteps;
  readonly keeping: SafeKeeping;
  readonly status: SessionStatus;
  readonly presence: Pick<OwnPresence, 'forget'>;
  readonly events: SessionEvents;
  /** Null before anything can arrive. */
  hidden: () => HiddenWriting | null;
}

interface SubmitOptions {
  /** Without these objects, nothing of the change applies. */
  readonly onlyIf?: readonly Id[] | undefined;
  /** To store in the same step as the change. */
  readonly replaced?: QueueChange | undefined;
  /** What undo or redo takes along, as far as that has no result yet. */
  readonly step?: PendingStep | undefined;
  /** The round that keeps the name, unless it is the one of now. */
  readonly unnamedBy?: Id | undefined;
}

/** Brings the changes of the person onto the board and to the server, and takes the answers. */
export class OwnChanges {
  readonly #ports: OwnChangesPorts;
  readonly #reveals = new Set<ReturnType<typeof setTimeout>>();
  #revealed: ReadonlySet<Id> = new Set();
  #unnamedBy: Id | null = null;

  constructor(ports: OwnChangesPorts) {
    this.#ports = ports;
  }

  /** What the last round has shown to everybody, if it was seen here. */
  get revealed(): ReadonlySet<Id> {
    return this.#revealed;
  }

  /** Tells the server which round keeps the name from what is made now, however late it arrives. */
  setUnnamedBy(round: Id | null): void {
    this.#unnamedBy = round;
  }

  /** Whether the server has not confirmed yet that the object exists. */
  isUnsaved(object: Id): boolean {
    return this.#ports.client.pending.some(({ transaction }) =>
      transaction.operations.some((each) => each.op === 'create' && each.object === object),
    );
  }

  /** Whether the others do not have the object yet and it is to reach them without a name. */
  isUnnamed(object: Id): boolean {
    return this.#ports.client.pending.some(
      ({ transaction: { unnamedBy, operations } }) =>
        unnamedBy !== undefined &&
        operations.some((each) => each.op === 'create' && each.object === object),
    );
  }

  stop(): void {
    for (const timer of this.#reveals) clearTimeout(timer);
  }

  /** Returns the transactions that carry the change. */
  submit(
    operations: readonly SentOperation[],
    texts: readonly OwnText[],
    { onlyIf = [], replaced, step, unnamedBy = this.#unnamedBy ?? undefined }: SubmitOptions = {},
  ): Id[] {
    const { open, hidden } = this.#withoutHidden(operations, texts);
    const needed = onlyIf.filter((id) => !this.#isHidden(id));
    const parts = transactionParts(open, needed.length > 0).map((part) => {
      // An earlier part may have deleted what only that one depends on.
      const own = needed.filter((id) => part.some(({ object }) => object === id));
      return this.#ports.client.submit(
        {
          ...{ id: this.#ports.newId(), operations: part },
          ...(own.length > 0 && { onlyIf: own }),
          ...(unnamedBy !== undefined && { unnamedBy }),
        },
        textsIn(part, texts),
        this.#ports.connection.state.type === 'live',
        step,
      );
    });
    if (parts.length > 0) {
      const put = parts.map(({ queued }) => queued);
      this.#ports.keeping.store(hidden.length > 0 ? { put } : { ...replaced, put });
    }
    if (hidden.length > 0 && replaced !== undefined) this.#ports.keeping.storeOnceSafe(replaced);
    if (parts.length > 0) this.take(joinOutcomes(parts.map(({ outcome }) => outcome)));
    this.send();
    return parts.map(({ queued }) => queued.transaction.id);
  }

  send(): void {
    if (this.#ports.connection.state.type !== 'live') return;
    for (
      let batch = this.#ports.client.nextBatch();
      batch !== null;
      batch = this.#ports.client.nextBatch()
    ) {
      this.#ports.connection.send({ type: 'transactions', transactions: batch });
    }
  }

  /** What goes on hidden stays stored for now. */
  take(
    { changed, settled, requeued, overruled, rejected, keptTexts, held }: Outcome,
    goesOnHidden: ReadonlySet<Id> = new Set(),
  ): void {
    if (held !== null) this.#revealAt(held.until);
    for (const each of settled) this.#ports.steps.settle(each);
    this.#forgetUnnamed(settled);
    const remove = settled
      .map(({ transaction }) => transaction.id)
      .filter((id) => !goesOnHidden.has(id));
    const unknown = this.#ports.keeping.withoutReplaced(keptTexts);
    if (remove.length > 0 || requeued.length > 0 || unknown.length > 0) {
      this.#ports.keeping.keep(unknown, { put: requeued, remove });
    }
    this.#ports.status.update({ overruled: [...this.#ports.status.state.overruled, ...overruled] });
    if (changed.size > 0) this.#ports.events.changed(changed);
    this.#ports.steps.recordArrived();
    for (const { reason } of rejected) this.#ports.events.rejected(reason);
    this.#ports.steps.store();
  }

  /** The others have these objects now, so the next message must not tell who still has them selected. */
  #forgetUnnamed(settled: Outcome['settled']): void {
    const created = settled
      .filter(({ transaction }) => transaction.unnamedBy !== undefined)
      .flatMap(({ transaction }) => transaction.operations)
      .filter(({ op }) => op === 'create');
    if (created.length > 0)
      this.#ports.presence.forget(new Set(created.map(({ object }) => object)));
  }

  #isHidden(note: Id): boolean {
    return this.#ports.hidden()?.has(note) === true;
  }

  #withoutHidden(
    operations: readonly SentOperation[],
    texts: readonly OwnText[],
  ): ReturnType<HiddenWriting['take']> {
    // Until the round is known, the server refuses what has to be hidden, and it goes on hidden then.
    const { open, hidden } = this.#ports.hidden()?.take(operations, texts) ?? {
      open: operations,
      hidden: [],
    };
    if (hidden.length > 0) this.#ports.steps.settleHidden(hidden);
    const isHiding = this.#ports.hidden()?.isHiding === true;
    if (isHiding && open.some(({ op }) => op === 'create')) this.#ports.events.addedOpenly();
    return { open, hidden };
  }

  /** Everybody sees it in the same moment, whenever it has arrived. */
  #revealAt(until: string): void {
    const moment = Date.parse(until);
    const timer = setTimeout(
      () => {
        this.#reveals.delete(timer);
        // First, because what comes too late depends on what everybody sees now.
        const outcome = this.#ports.client.release(moment);
        this.#revealed = outcome.changed;
        this.#ports.hidden()?.shown();
        this.take(outcome);
        this.#ports.events.revealed(outcome.changed);
      },
      moment - this.#ports.clock.at(Date.now()),
    );
    this.#reveals.add(timer);
  }
}
