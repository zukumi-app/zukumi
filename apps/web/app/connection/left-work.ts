import {
  emptyTextField,
  needsDecision,
  type DocumentView,
  type Id,
  type Point,
  type QueuedTransaction,
} from '@zukumi/model';
import { newNote } from './adoption';
import type { QueueChange } from './queue-storage';
import type { SafeKeeping } from './safe-keeping';
import type { Gesture, SessionState } from './session-contract';
import type { SessionStatus } from './session-status';

export interface LeftWorkPorts {
  readonly view: DocumentView;
  readonly status: SessionStatus;
  readonly keeping: SafeKeeping;
  newId: () => Id;
  mayEdit: () => boolean;
  hasStopped: () => boolean;
  textTools: () => Promise<unknown>;
  perform: (gesture: Gesture, replaced: QueueChange) => void;
}

/** Changes and texts that have waited in this browser until the person decides about them. */
export class LeftWork {
  readonly #ports: LeftWorkPorts;
  readonly #renamed = new Map<Id, Id>();

  constructor(ports: LeftWorkPorts) {
    this.#ports = ports;
  }

  /** Leaves to the person what is too old to be sent, and names it. */
  setAside(waiting: readonly QueuedTransaction[], epoch: Id): ReadonlySet<Id> {
    const now = Date.now();
    const old = waiting.filter((item) => needsDecision(item, epoch, now));
    const { undecided } = this.#ports.status.state;
    const known = new Set(undecided.map(({ transaction }) => transaction.id));
    const added = old.filter(({ transaction }) => !known.has(transaction.id));
    this.#ports.status.update({ undecided: [...undecided, ...added] });
    return new Set(old.map(({ transaction }) => transaction.id));
  }

  /** Applies an old change to the board of today. Loads the text format only when it is needed. */
  async adopt(transaction: Id, place: Point): Promise<void> {
    // Loaded together with what undo needs for the texts.
    const [{ textUpdateFrom }, { adopt }] = await Promise.all([
      import('@zukumi/model/text'),
      import('./old-change'),
      this.#ports.textTools(),
    ]);
    const queued = this.#ports.status.state.undecided.find(
      (item) => item.transaction.id === transaction,
    );
    if (queued === undefined || !this.#ports.mayEdit()) return;
    const { operations, texts, contents } = adopt(queued, {
      view: this.#ports.view,
      renamed: this.#renamed,
      place,
      newId: () => this.#ports.newId(),
      textUpdate: textUpdateFrom,
    });
    if (operations.length === 0) {
      this.discard(transaction);
      return;
    }
    const without = (): readonly QueuedTransaction[] =>
      this.#ports.status.state.undecided.filter((item) => item !== queued);
    this.#ports.status.update({ undecided: without() });
    this.#replaceStored({ operations, texts, contents }, { remove: [transaction] }, () => {
      this.#ports.status.update({ undecided: [...without(), queued] });
    });
  }

  /**
   * Puts something on the board that has waited in this browser. It only goes from there together with
   * the new change being stored, and is offered again if that fails.
   */
  #replaceStored(gesture: Gesture, replaced: QueueChange, offerAgain: () => void): void {
    this.#ports.perform(gesture, replaced);
    void this.#ports.keeping.stored.then((isStored) => {
      if (!isStored && !this.#ports.hasStopped()) offerAgain();
    });
  }

  discard(transaction: Id): void {
    const undecided = this.#ports.status.state.undecided.filter(
      (item) => item.transaction.id !== transaction,
    );
    this.#ports.status.update({ undecided });
    this.#ports.keeping.store({ remove: [transaction] });
  }

  /** Puts a kept text back on the board as a new note. */
  async insertText(id: Id, place: Point): Promise<void> {
    const { textUpdateFrom } = await import('@zukumi/model/text');
    const kept = this.#ports.status.state.keptTexts.find((text) => text.id === id);
    // Without the right nothing would be saved, and forgetting the text would lose it.
    if (kept === undefined || !this.#ports.mayEdit()) return;
    const object = this.#ports.newId();
    const update = textUpdateFrom(kept.content, emptyTextField(object));
    const without = (): SessionState['keptTexts'] =>
      this.#ports.status.state.keptTexts.filter((text) => text.id !== id);
    this.#ports.status.update({ keptTexts: without() });
    const gesture: Gesture = {
      operations: [
        newNote(object, place, this.#ports.view),
        { op: 'text', object, field: 'text', generation: object, update },
      ],
      texts: [{ object, field: 'text', content: kept.content }],
      selectAfter: [object],
    };
    this.#replaceStored(gesture, { forget: [id] }, () => {
      this.#ports.status.update({ keptTexts: [...without(), kept] });
    });
  }
}
