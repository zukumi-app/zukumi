import {
  createHiddenNotes,
  orderBetween,
  phaseOf,
  type DocumentView,
  type HiddenNoteDraft,
  type HiddenNoteSurroundings,
  type HiddenResult,
  type Id,
  type KeptText,
  type ObjectOf,
  type Operation,
  type OwnText,
  type Phase,
  type QueuedTransaction,
  type RejectReason,
  type RoundInfo,
  type ServerMessage,
  type TransactionResult,
  type WaitingHiddenNote,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';
import type { ServerClock } from '../workshop/server-clock';
import { addedText } from './added-text';
import type { HiddenChange, StoredHiddenNote } from './hidden-storage';
import { lateStep, type LateStep } from './late-note';
import { openOrders } from './open-orders';
import { hiddenStacks, placesOutside } from './hidden-stacks';
import { withoutHidden, withoutLoneGroups } from './open-references';

export interface Taken {
  readonly open: readonly Operation[];
  readonly hidden: readonly Operation[];
}

/** What becomes of changes the server has refused because a round began. */
export interface Adopted {
  /** Number of notes that go on hidden. */
  readonly adopted: number;
  /** What was refused together with them although it may stay open. */
  readonly rest: { readonly operations: readonly Operation[]; readonly texts: readonly OwnText[] };
}

type OwnHiddenNotes = Extract<ServerMessage, { type: 'own_hidden_notes' }>;

export interface HiddenWritingPorts {
  /** The board everybody shares, with the own waiting changes. */
  readonly board: DocumentView;
  readonly clock: Pick<ServerClock, 'at'>;
  send(note: HiddenNoteDraft): void;
  store(change: HiddenChange): void;
  /** Own hidden notes look different. */
  changed(ids: ReadonlySet<Id>): void;
  /** The server has found another place for the notes. */
  placed(ids: ReadonlySet<Id>): void;
  /** The server refuses the text for another reason than the end of the round. */
  refused(text: OwnText, cause: KeptText['cause']): void;
  /** The same without a text to keep, because the person is asked about it after the reveal. */
  rejected(cause: RejectReason): void;
  /** Everybody sees the own notes now, but nothing may tell whose they are. */
  unnamed(notes: ReadonlySet<Id>): void;
  /** The note came after the reveal. Told once the others are in view. It stays in the storage. */
  late(note: StoredHiddenNote, step: LateStep): void;
  newId(): Id;
}

/**
 * Everything the person writes while a round hides it. It never enters the queue of the board, so
 * that nothing of it can reach the others by mistake.
 */
export class HiddenWriting {
  /** The board with the own hidden notes on it. */
  readonly view: DocumentView;
  readonly #ports: HiddenWritingPorts;
  readonly #notes = createHiddenNotes();
  readonly #waiting = new Map<Id, StoredHiddenNote>();
  /** Waits until the notes of the others are in view. */
  #late: StoredHiddenNote[] = [];
  /** Not known until the server has told about it. */
  #round: RoundInfo | null | undefined;
  /** Ids of notes that have been sent twice already. */
  readonly #renewed = new Set<Id>();
  /** Has arrived before the round it belongs to. */
  #early: OwnHiddenNotes | null = null;
  /** Notes confirmed since the connection began, until the list of what the server had by then. */
  #confirmed: Set<Id> | null = null;

  constructor(ports: HiddenWritingPorts) {
    this.#ports = ports;
    this.view = this.#notes.over(ports.board);
  }

  /** The board without the own hidden notes. Open changes may only depend on this. */
  get openView(): DocumentView {
    const { board } = this.#ports;
    const ids = [...board.ids()].filter((id) => !this.has(id));
    return {
      size: ids.length,
      get: (id) => (this.has(id) ? undefined : board.get(id)),
      ids: () => ids,
    };
  }

  /** Whether every new note is hidden, wherever it is made. */
  get isHiding(): boolean {
    const phase = this.#phase;
    return phase !== null && phase !== 'announced' && phase !== 'over';
  }

  /** Notes the server has not confirmed. */
  get waiting(): readonly Id[] {
    return [...this.#waiting.keys()];
  }

  get waitingSince(): number | null {
    const times = [...this.#waiting.values()].map(({ createdAt }) => createdAt);
    return times.length === 0 ? null : Math.min(...times);
  }

  has(id: Id): boolean {
    return this.#notes.has(id);
  }

  /** What this browser has kept from an earlier visit. */
  async open(stored: readonly StoredHiddenNote[]): Promise<void> {
    if (stored.length === 0) return;
    const surroundings = await this.#surroundings();
    for (const note of stored) this.#waiting.set(note.draft.id, note);
    this.#ports.changed(this.#notes.receiveWaiting(stored, surroundings));
  }

  setRound(round: RoundInfo | null): void {
    const isOther = round?.id !== this.#round?.id;
    const { names } = this.#round ?? strictest;
    this.#round = round;
    if (isOther || !this.isHiding) this.#reveal({ names });
    const early = this.#early;
    this.#early = null;
    if (early !== null && early.round === round?.id) void this.receiveOwn(early);
  }

  /** What the server has saved for the person. */
  async receiveOwn(message: OwnHiddenNotes): Promise<void> {
    const { round, notes } = message;
    if (this.#round?.id !== round) {
      this.#early = message;
      return;
    }
    const surroundings = await this.#surroundings();
    // The round may have ended while the text format was loading.
    if (this.#round?.id !== round || !this.isHiding) return;
    const confirmed = this.#confirmed ?? undefined;
    this.#confirmed = null;
    this.#ports.changed(this.#notes.receiveSaved(round, notes, surroundings, confirmed));
  }

  /** After connecting again. The server recognises versions it has already saved. */
  sendWaiting(): void {
    this.#confirmed = new Set();
    for (const { draft } of this.#waiting.values()) this.#ports.send(draft);
  }

  /** Does what concerns hidden notes. The open rest is for the board and tells nothing about them. */
  take(operations: readonly Operation[], texts: readonly OwnText[]): Taken {
    const created = this.isHiding
      ? operations.flatMap((operation) =>
          operation.op === 'create' && operation.kind === 'note' ? operation : [],
        )
      : [];
    const ids = new Set(created.map(({ object }) => object));
    const isHidden = ({ object }: Operation): boolean => ids.has(object) || this.has(object);
    const stacks = hiddenStacks(operations, isHidden);
    const places = placesOutside(
      created.map(({ object: id, props }) => ({ id, parent: props.parent ?? null })),
      stacks,
    );
    const hidden = operations.filter(isHidden).map((operation) => {
      const place = operation.op === 'create' ? places.get(operation.object) : undefined;
      if (operation.op !== 'create' || place === undefined) return operation;
      return { ...operation, props: { ...operation.props, ...place } } as Operation;
    });
    const isUnseen = (id: Id): boolean => ids.has(id) || this.has(id) || stacks.has(id);
    if (hidden.length > 0) {
      this.#save(this.#notes.apply(this.#round?.id ?? null, hidden, texts));
      this.#ports.changed(new Set(hidden.map(({ object }) => object)));
    }
    const open = operations.filter(({ object }) => !isUnseen(object));
    if (!this.isHiding && this.#waiting.size === 0) return { open, hidden };
    const unnamed = withoutHidden(open, isUnseen);
    const { openView } = this;
    return { open: openOrders(withoutLoneGroups(unnamed, openView), openView), hidden };
  }

  /**
   * Hides new notes the server has refused because the round began while they were on their way. To
   * be called while they are still in view.
   */
  adoptRefused(
    results: readonly TransactionResult[],
    pending: readonly QueuedTransaction[],
  ): Adopted {
    const round = this.#round ?? null;
    const refused = new Set(results.filter(isLocked).map(({ transaction }) => transaction));
    const lost = pending.filter(({ transaction }) => refused.has(transaction.id));
    const operations = lost.flatMap(({ transaction }) => transaction.operations);
    const notes =
      round === null
        ? []
        : operations
            .filter(({ op }) => op === 'create')
            .flatMap(({ object }) => this.#noteOnBoard(object) ?? []);
    if (round === null || notes.length === 0) {
      return { adopted: 0, rest: { operations: [], texts: [] } };
    }
    const ids = new Set(notes.map(({ id }) => id));
    const stacks = hiddenStacks(operations, ({ object }) => ids.has(object));
    const places = placesOutside(
      notes.map(({ id, props }) => ({ id, parent: props.parent })),
      stacks,
    );
    const loose = notes.map((note) => ({
      ...note,
      props: { ...note.props, ...places.get(note.id) },
    }));
    this.#save(this.#notes.adopt(round.id, loose));
    const isOther = ({ object }: { readonly object: Id }): boolean =>
      !ids.has(object) && !stacks.has(object);
    const mixed = lost.filter(({ transaction }) => !transaction.operations.every(isOther));
    return {
      adopted: notes.length,
      rest: {
        operations: withoutHidden(
          mixed.flatMap(({ transaction }) => transaction.operations.filter(isOther)),
          (id) => stacks.has(id),
        ),
        texts: mixed.flatMap(({ texts }) => texts.filter(isOther)),
      },
    };
  }

  /**
   * What was typed into an open note after the round had begun goes on in a hidden one. Returns
   * false if the text has to be kept in another way.
   */
  continueText({ object, content }: OwnText): boolean {
    const note = this.#noteOnBoard(object);
    if (note === undefined || !this.isHiding) return false;
    const added = addedText(note.texts.text?.content, content);
    if (added !== null) void this.#write(note, added);
    return true;
  }

  receiveResults(results: readonly HiddenResult[]): void {
    for (const { id, status } of results) if (status === 'saved') this.#confirmed?.add(id);
    const { changed, refused } = this.#notes.receiveResults(results);
    const stillWaiting = new Set(this.#notes.waiting().map(({ draft }) => draft.id));
    const done = new Set(this.waiting.filter((id) => !stillWaiting.has(id)));
    for (const { status, wasSaved, draft } of refused) {
      const known = this.#waiting.get(draft.id);
      if (known === undefined) continue;
      const note = { ...known, wasSaved };
      if (status === 'invalid' && !wasSaved && this.#renew(draft)) continue;
      if (status !== 'round_over') this.#giveUp(note, status);
      // An ordinary new note would name its writer, so without names the text waits for the reveal.
      if (status !== 'round_over' && note.names === 'shown') {
        // Whoever keeps the text removes the stored note as soon as the text is safe.
        if (draft.content !== null && done.delete(draft.id)) this.#waiting.delete(draft.id);
        continue;
      }
      this.#late.push(note);
      this.#waiting.delete(draft.id);
      done.delete(draft.id);
    }
    for (const id of done) this.#waiting.delete(id);
    if (done.size > 0) this.#ports.store({ remove: [...done] });
    if (changed.size > 0) {
      this.#ports.changed(changed);
      this.#ports.placed(changed);
    }
    // Without knowing the round, a confirmed note could be one that is still hidden.
    if (this.#round !== undefined && !this.isHiding) this.#reveal();
  }

  /** What the server has announced is in view. During writing that is not the reveal. */
  shown(): void {
    const phase = this.#phase;
    if (phase !== 'running' && phase !== 'countdown') this.#reveal();
  }

  /** The board shows the own notes among those of the others. */
  #reveal({ names }: Pick<RoundInfo, 'names'> = this.#round ?? strictest): void {
    const gone = this.#notes.forget(this.isHiding ? this.#round?.id : null);
    if (gone.size > 0) {
      if (names !== 'shown') this.#ports.unnamed(gone);
      this.#ports.changed(gone);
    }
    const late = this.#late;
    this.#late = [];
    for (const note of late) this.#tellLate(note);
  }

  #tellLate(note: StoredHiddenNote): void {
    this.#ports.late(note, lateStep(note, this.#ports.board));
  }

  get #phase(): Phase | null {
    return this.#round ? phaseOf(this.#round, this.#ports.clock.at(Date.now())) : null;
  }

  async #write({ props }: ObjectOf<'note'>, content: OwnText['content']): Promise<void> {
    const round = this.#round ?? null;
    const { textField } = await this.#surroundings();
    const object = this.#ports.newId();
    this.#renewed.add(object);
    if (round !== null && (this.#round?.id !== round.id || !this.isHiding)) {
      // The round has ended while the text format was loading.
      this.#tellLate(lateNote(object, round, props, content));
      return;
    }
    const { author: _, imported: _imported, ...look } = props;
    const [update = ''] = textField(content, object).tail ?? [];
    this.take(
      [
        { op: 'create', object, kind: 'note', props: look },
        { op: 'text', object, field: 'text', generation: object, update },
      ],
      [{ object, field: 'text', content }],
    );
  }

  #save(notes: readonly WaitingHiddenNote[]): void {
    const now = Date.now();
    const put = notes.map((note): StoredHiddenNote => {
      const { createdAt, names } = this.#waiting.get(note.draft.id) ?? {
        createdAt: now,
        names: (this.#round ?? strictest).names,
      };
      return { ...note, names, createdAt, addedAs: null };
    });
    if (put.length === 0) return;
    for (const note of put) this.#waiting.set(note.draft.id, note);
    this.#ports.store({ put });
    for (const { draft } of put) this.#ports.send(draft);
  }

  /** Sends the note once more under a new id, because its own may belong to something else. */
  #renew({ id, content }: HiddenNoteDraft): boolean {
    const note = this.#notes.over(this.#ports.board).get(id);
    if (content === null || note?.kind !== 'note' || this.#renewed.has(id)) return false;
    this.#notes.drop(id);
    this.#ports.changed(new Set([id]));
    void this.#write(note, content);
    return true;
  }

  #giveUp({ draft, wasSaved, names }: StoredHiddenNote, cause: RejectReason): void {
    const { id, content } = draft;
    if (names !== 'shown') this.#ports.rejected(cause);
    else if (content !== null) this.#ports.refused({ object: id, field: 'text', content }, cause);
    if (wasSaved) return;
    this.#notes.drop(id);
    this.#ports.changed(new Set([id]));
  }

  #noteOnBoard(id: Id): ObjectOf<'note'> | undefined {
    const object = this.#ports.board.get(id);
    return object?.kind === 'note' ? object : undefined;
  }

  /** Loads the text format only when it is needed. */
  async #surroundings(): Promise<HiddenNoteSurroundings> {
    const { textFieldFrom } = await import('./text-field-from');
    return { order: orderBetween(highestOrder(this.view), null), textField: textFieldFrom };
  }
}

function lateNote(
  id: Id,
  { id: round, names }: RoundInfo,
  { x, y, format, scale, color }: ObjectOf<'note'>['props'],
  content: OwnText['content'],
): StoredHiddenNote {
  const look = { format, scale, color };
  const draft = { round, id, version: 1, place: { x, y }, look, content };
  return { draft, wasSaved: false, names, createdAt: Date.now(), addedAs: null };
}

/** Without a known round nobody may learn more than after an anonymous one. */
const strictest = { names: 'anonymous' } as const;

function isLocked(result: TransactionResult): boolean {
  return result.status === 'rejected' && result.reason === 'locked_by_round';
}
