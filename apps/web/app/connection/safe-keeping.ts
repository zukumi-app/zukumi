import { plainText, type Id, type KeptText, type OwnText } from '@zukumi/model';
import type { HiddenChange, StoredHiddenNote } from '../rounds/hidden-storage';
import type { QueueChange, StoredText } from './queue-storage';
import type { SessionPorts } from './session-contract';
import type { SessionStatus } from './session-status';

export interface SafeKeepingPorts {
  readonly session: Pick<SessionPorts, 'storage' | 'hiddenStorage' | 'newId'>;
  readonly status: SessionStatus;
  /** Whether a version of the hidden note still has to reach the server. */
  readonly isStillWaiting: (note: Id) => boolean;
  /** Drafts of hidden notes that had to wait for another one of the same note. */
  readonly goOnWith: (notes: readonly StoredHiddenNote[]) => void;
  readonly failed: () => void;
}

/** What the browser stores for later, and the texts that have lost their place. */
export class SafeKeeping {
  readonly #ports: SafeKeepingPorts;
  #saving: Promise<void> = Promise.resolve();
  #stored: Promise<boolean> = Promise.resolve(true);
  /** The same for all hidden notes since the server had confirmed every one of them. */
  #hiddenStored: Promise<boolean> = Promise.resolve(true);
  #isClosed = false;
  /** What replaced texts were written in. Their last version is kept, earlier ones still wait. */
  readonly #replaced = new Set<string>();

  constructor(ports: SafeKeepingPorts) {
    this.#ports = ports;
  }

  /** Whether the browser has stored the latest change of the queue. */
  get stored(): Promise<boolean> {
    return this.#stored;
  }

  store(change: QueueChange): void {
    this.#stored = this.#saveNext(() => this.#ports.session.storage.save(change));
  }

  storeHidden(change: HiddenChange): void {
    const saved = this.#saveNext(() => this.#saveHidden(change));
    this.#hiddenStored = Promise.all([this.#hiddenStored, saved]).then((all) => all.every(Boolean));
  }

  /** Resolves once the browser has stored every change until now, or the server has confirmed them. */
  async whenSafe(): Promise<void> {
    if (!(await this.#areStored())) await this.#ports.status.whenConfirmed();
  }

  /** The server has every hidden note, so none depends on the browser any more. */
  hiddenConfirmed(): void {
    this.#hiddenStored = Promise.resolve(true);
  }

  /** Until the hidden notes are safe, the refused changes are the only copy that outlives the page. */
  forgetOnceSafe(transactions: readonly Id[]): void {
    const areStored = this.#areStored();
    void this.#saveNext(async () => {
      if (await areStored) {
        await this.#ports.session.storage.save({ remove: transactions });
        return;
      }
      void this.#ports.status.whenConfirmed().then(() => {
        if (!this.#isClosed) this.store({ remove: transactions });
      });
    });
  }

  /** Hidden notes lie in a storage of their own, so nothing can be stored together with them. */
  storeOnceSafe(change: QueueChange): void {
    const isSafe = this.#areStored();
    this.#stored = this.#saveNext(async () => {
      if (!(await isSafe)) throw new Error('What takes its place is not stored');
      await this.#ports.session.storage.save(change);
    });
  }

  async #areStored(): Promise<boolean> {
    const areStored = await Promise.all([this.#stored, this.#hiddenStored]);
    return areStored.every(Boolean);
  }

  keepText(text: OwnText, cause: KeptText['cause']): void {
    if (cause === 'text_replaced' && text.basis !== undefined)
      this.#replaced.add(placeOfBasis(text));
    this.keep([{ ...text, cause, at: Date.now() }]);
  }

  /** Without earlier versions of a text whose last version is kept already. */
  withoutReplaced(texts: readonly KeptText[]): KeptText[] {
    return texts.filter((text) => !this.#replaced.has(placeOfBasis(text)));
  }

  /**
   * A text only takes the place of an earlier one it contains. Everything else stays until the person
   * has inserted or discarded it.
   */
  keep(texts: readonly KeptText[], change: QueueChange = {}): void {
    const { session, status } = this.#ports;
    const keep = texts.map((text) => ({
      ...text,
      ...(this.#wasUnnamed(text.object) && { wasUnnamed: true as const }),
      id: session.newId(),
    }));
    const isReplaced = (old: StoredText): boolean =>
      texts.some(
        ({ object, field, content }) =>
          object === old.object &&
          field === old.field &&
          plainText(content).includes(plainText(old.content)),
      );
    const forget = status.state.keptTexts.filter(isReplaced).map(({ id }) => id);
    const rest = status.state.keptTexts.filter((old) => !isReplaced(old));
    // Together, so that a refused text is never in neither place.
    this.store({ ...change, keep, forget });
    status.update({ keptTexts: [...rest, ...keep] });
  }

  /** What was typed last belongs to changes that can no longer appear without a name. */
  #wasUnnamed(id: Id): boolean {
    return this.#ports.status.state.undecided.some(
      ({ transaction: { operations, unnamedBy } }) =>
        unnamedBy !== undefined && operations.some(({ object }) => object === id),
    );
  }

  forgetText(id: Id): void {
    const { status } = this.#ports;
    status.update({ keptTexts: status.state.keptTexts.filter((text) => text.id !== id) });
    this.store({ forget: [id] });
  }

  forgetLate(id: Id): void {
    this.#stopAsking(id);
    this.storeHidden({ remove: [id] });
  }

  /** The text of the hidden note has gone to the queue. Until it is safe there, the note stays. */
  forgetOnceStored(id: Id): void {
    const isStored = this.#stored;
    this.#stopAsking(id);
    void this.#saveNext(async () => {
      if (!(await isStored)) return;
      // The person may have gone on writing meanwhile.
      if (this.#ports.isStillWaiting(id)) return;
      await this.#saveHidden({ remove: [id] });
    });
  }

  /** Closes the storage as soon as everything is in it. */
  close(): void {
    this.#isClosed = true;
    void this.#saving.finally(() => {
      this.#ports.session.storage.close();
      this.#ports.session.hiddenStorage.close();
    });
  }

  async #saveHidden(change: HiddenChange): Promise<void> {
    const { session, goOnWith } = this.#ports;
    await session.hiddenStorage.save(change);
    if (this.#isClosed || (change.remove ?? []).length === 0) return;
    const left = await session.hiddenStorage.left();
    if (left.length > 0) goOnWith(left);
  }

  #stopAsking(id: Id): void {
    const { status } = this.#ports;
    status.update({ lateNotes: status.state.lateNotes.filter(({ draft }) => draft.id !== id) });
  }

  /** Begins at once, because the page may close any moment. The storage keeps the order. */
  #saveNext(save: () => Promise<void>): Promise<boolean> {
    const saved = save().then(
      () => true,
      () => {
        this.#ports.failed();
        return false;
      },
    );
    this.#saving = Promise.all([this.#saving, saved]).then(() => undefined);
    return saved;
  }
}

function placeOfBasis({ object, field, basis = '' }: OwnText): string {
  return [object, field, basis].join(' ');
}
