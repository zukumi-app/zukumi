import {
  createHiddenNotes,
  orderBetween,
  without,
  type DocumentView,
  type HiddenNoteSurroundings,
  type Id,
  type KeptText,
  type ObjectOf,
  type SentOperation,
  type OwnText,
  type QueuedTransaction,
  type RejectReason,
  type ServerMessage,
  type TransactionResult,
  type WaitingHiddenNote,
} from '@zukumi/model';
import {
  phaseOf,
  type HiddenNoteDraft,
  type HiddenResult,
  type Phase,
  type RoundInfo,
} from '@zukumi/model/service';
import { highestOrder } from '../connection/adoption';
import { untilLoaded } from '../loading/retry';
import type { ServerClock } from '../workshop/server-clock';
import { addedText } from './added-text';
import { withProps, writableProps } from './changed-operation';
import type { HiddenChange, StoredHiddenNote } from './hidden-storage';
import { lateStep, type LateStep } from './late-note';
import { openOrders } from './open-orders';
import { hiddenStacks, placesOutside } from './hidden-stacks';
import { withoutHidden, withoutLoneGroups } from './open-references';

const importTextField = () => import('./text-field-from');
/** Far enough that both notes can be seen and taken. */
const besideLost = 24;
const retryAfter = 2_000;

/** For a moment without a connection. */
const importTextFieldSoon = untilLoaded(
  importTextField,
  () =>
    new Promise((resolve) => {
      setTimeout(resolve, retryAfter);
    }),
);

export interface Taken {
  readonly open: readonly SentOperation[];
  readonly hidden: readonly SentOperation[];
}

/** What becomes of changes the server has refused because a round began. */
export interface Adopted {
  /** Number of notes that go on hidden. */
  readonly adopted: number;
  /** What was refused together with them although it may stay open. */
  readonly rest: {
    readonly operations: readonly SentOperation[];
    readonly texts: readonly OwnText[];
  };
}

type HiddenNotes = ReturnType<typeof createHiddenNotes>;
type Refusal = ReturnType<HiddenNotes['receiveResults']>['refused'][number];
type OwnHiddenNotes = Extract<ServerMessage, { type: 'own_hidden_notes' }>;

export interface HiddenWritingPorts {
  /** The board everybody shares, with the own waiting changes. */
  readonly board: DocumentView;
  readonly clock: Pick<ServerClock, 'at'>;
  send: (note: WaitingHiddenNote) => void;
  store: (change: HiddenChange) => void;
  /** Own hidden notes look different. */
  changed: (ids: ReadonlySet<Id>) => void;
  /** Whether the person has the note open for writing. */
  isWriting: (note: Id) => boolean;
  /** The server has found another place for the notes. */
  placed: (ids: ReadonlySet<Id>) => void;
  /** The server refuses the text for another reason than the end of the round. */
  refused: (text: OwnText, cause: KeptText['cause']) => void;
  /** The same without a text to keep, because the person is asked about it after the reveal. */
  rejected: (cause: RejectReason) => void;
  /** Everybody sees the own notes now, but nothing may tell whose they are. */
  unnamed: (notes: ReadonlySet<Id>) => void;
  /** The note came after the reveal. Told once the others are in view. It stays in the storage. */
  late: (note: StoredHiddenNote, step: LateStep) => void;
  newId: () => Id;
}

/**
 * Everything the person writes while a round hides it. It never enters the queue of the board, so
 * that nothing of it can reach the others by mistake.
 */
export class HiddenWriting {
  /** The board with the own hidden notes on it. */
  readonly view: DocumentView;
  readonly #ports: HiddenWritingPorts;
  readonly #notes: HiddenNotes;
  readonly #waiting = new Map<Id, StoredHiddenNote>();
  /** Drafts of closed tabs in notes the person is writing in. */
  readonly #postponed = new Map<Id, StoredHiddenNote>();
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
    this.#notes = createHiddenNotes(ports.newId);
    this.view = this.#notes.over(ports.board);
  }

  /** The board without the own hidden notes. Open changes may only depend on this. */
  get openView(): DocumentView {
    const { board } = this.#ports;
    const ids = (): Id[] => [...board.ids()].filter((id) => !this.has(id));
    return {
      get size() {
        return ids().length;
      },
      get: (id) => (this.has(id) ? undefined : board.get(id)),
      ids,
    };
  }

  /** The round that hides what is written now. */
  get hidingRound(): Id | null {
    return this.isHiding ? (this.#round?.id ?? null) : null;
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
    this.#takeUp(stored, await this.#surroundings(importTextField));
  }

  #takeUp(stored: readonly StoredHiddenNote[], surroundings: HiddenNoteSurroundings): void {
    for (const note of stored) this.#waiting.set(note.draft.id, note);
    this.#ports.changed(this.#notes.receiveWaiting(stored, surroundings));
  }

  /**
   * Drafts of closed tabs, now that the server has decided about the ones before them. A note the
   * person is writing in keeps its text until they have left it.
   */
  async goOnWith(stored: readonly StoredHiddenNote[]): Promise<void> {
    const surroundings = await this.#surroundings(importTextField);
    // Whatever waits already comes up again once it is confirmed.
    const free = stored.filter(({ draft }) => !this.#waiting.has(draft.id));
    for (const note of free) this.#postponed.set(note.draft.id, note);
    const next = [...this.#postponed.values()].filter(
      ({ draft }) => !this.#ports.isWriting(draft.id),
    );
    for (const { draft } of next) this.#postponed.delete(draft.id);
    this.#takeUp(next, surroundings);
    for (const note of next) this.#ports.send(note);
  }

  /** The person has begun to write somewhere or has left a note. */
  writingChanged(): void {
    if (this.#postponed.size > 0) void this.goOnWith([]);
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
    if (!this.#isCurrent(round)) {
      this.#early = message;
      return;
    }
    const surroundings = await this.#surroundings();
    // The round may have ended while the text format was loading.
    if (!this.#isWriting(round)) return;
    const confirmed = this.#confirmed ?? undefined;
    this.#confirmed = null;
    this.#ports.changed(this.#notes.receiveSaved(round, notes, surroundings, confirmed));
    this.#keepLost();
  }

  /** Another tab was faster in the same note. What it does not have goes on in a new one beside it. */
  #keepLost(): void {
    for (const note of this.#notes.takeLost()) {
      const content = note.texts['text']?.content;
      const { x, y } = note.props;
      const props = { ...note.props, x: x + besideLost, y: y + besideLost };
      if (content !== undefined) void this.#write({ ...note, props }, content);
    }
    const done = this.#settled().filter((id) => this.#notes.has(id));
    for (const id of done) this.#waiting.delete(id);
    if (done.length > 0) this.#ports.store({ remove: done });
  }

  /** Notes the browser no longer has to keep. */
  #settled(): readonly Id[] {
    const waiting = new Set(this.#notes.waiting().map(({ draft }) => draft.id));
    return this.waiting.filter((id) => !waiting.has(id) && !this.#notes.isBeaten(id));
  }

  /** After connecting again. The server recognises versions it has already saved. */
  sendWaiting(): void {
    this.#confirmed = new Set();
    for (const note of this.#waiting.values()) this.#ports.send(note);
  }

  /** Does what concerns hidden notes. The open rest is for the board and tells nothing about them. */
  take(operations: readonly SentOperation[], texts: readonly OwnText[]): Taken {
    const created = this.isHiding
      ? operations.flatMap((operation) =>
          operation.op === 'create' && operation.kind === 'note' ? operation : [],
        )
      : [];
    const ids = new Set(created.map(({ object }) => object));
    const isHidden = ({ object }: SentOperation): boolean => ids.has(object) || this.has(object);
    const stacks = hiddenStacks(operations, isHidden);
    const places = placesOutside(
      created.map(({ object: id, props: { parent } }) => ({
        id,
        parent: typeof parent === 'string' ? parent : null,
      })),
      stacks,
    );
    const hidden = operations.filter(isHidden).map((operation) => {
      const place = operation.op === 'create' ? places.get(operation.object) : undefined;
      if (operation.op !== 'create' || place === undefined) return operation;
      return withProps(operation, { ...place });
    });
    const isUnseen = (id: Id): boolean => ids.has(id) || this.has(id) || stacks.has(id);
    if (hidden.length > 0) {
      this.#save(this.#notes.apply(this.#round?.id ?? null, hidden, texts));
      this.#ports.changed(new Set(hidden.map(({ object }) => object)));
    }
    const open = operations.filter(({ object }) => !isUnseen(object));
    if (open.length === 0 || (!this.isHiding && this.#waiting.size === 0)) return { open, hidden };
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
    const added = addedText(note.texts['text']?.content, content);
    if (added !== null) void this.#write(note, added);
    return true;
  }

  receiveResults(results: readonly HiddenResult[]): void {
    for (const { id, status } of results) if (status === 'saved') this.#confirmed?.add(id);
    const { changed, refused } = this.#notes.receiveResults(results);
    const done = new Set(this.#settled());
    for (const refusal of refused) this.#receiveRefusal(refusal, done);
    for (const id of done) this.#waiting.delete(id);
    if (done.size > 0) this.#ports.store({ remove: [...done] });
    if (changed.size > 0) {
      this.#ports.changed(changed);
      this.#ports.placed(changed);
    }
    // Without knowing the round, a confirmed note could be one that is still hidden.
    if (this.#round !== undefined && !this.isHiding) this.#reveal();
  }

  /** Notes that need no more care by themselves are taken from those that are done. */
  #receiveRefusal({ status, wasSaved, draft }: Refusal, done: Set<Id>): void {
    const known = this.#waiting.get(draft.id);
    if (known === undefined) return;
    const note = { ...known, wasSaved };
    if (status === 'invalid' && !wasSaved && this.#renew(draft)) return;
    if (status !== 'round_over') this.#giveUp(note, status);
    // An ordinary new note would name its writer, so without names the text waits for the reveal.
    if (status !== 'round_over' && note.names === 'shown') {
      // Whoever keeps the text removes the stored note as soon as the text is safe.
      if (draft.content !== null && done.delete(draft.id)) this.#waiting.delete(draft.id);
      return;
    }
    this.#late.push(note);
    this.#waiting.delete(draft.id);
    done.delete(draft.id);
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

  #isCurrent(round: Id): boolean {
    return this.#round?.id === round;
  }

  /** Whether the round still goes on. */
  #isWriting(round: Id): boolean {
    return this.#isCurrent(round) && this.isHiding;
  }

  get #phase(): Phase | null {
    const round = this.#round ?? null;
    return round === null ? null : phaseOf(round, this.#ports.clock.at(Date.now()));
  }

  async #write({ props }: ObjectOf<'note'>, content: OwnText['content']): Promise<void> {
    const round = this.#round ?? null;
    const object = this.#ports.newId();
    this.#renewed.add(object);
    // Safe in the browser, even if the page closes before the text format has loaded.
    const kept =
      round === null
        ? null
        : lateNote(object, round, props, { content, addedAs: this.#ports.newId() });
    if (kept !== null) this.#ports.store({ put: [kept] });
    const { textField } = await this.#surroundings();
    if (kept !== null && !this.#isWriting(kept.draft.round)) {
      // The round has ended while the text format was loading.
      this.#tellLate(kept);
      return;
    }
    const [update = ''] = textField(content, object).tail ?? [];
    this.take(
      [
        { op: 'create', object, kind: 'note', props: writableProps(props) },
        { op: 'text', object, field: 'text', generation: object, update },
      ],
      [{ object, field: 'text', content }],
    );
  }

  #save(notes: readonly WaitingHiddenNote[]): void {
    const now = Date.now();
    const put = notes.map((note): StoredHiddenNote => {
      const known = this.#waiting.get(note.draft.id);
      const { createdAt, names } = known ?? {
        createdAt: now,
        names: (this.#round ?? strictest).names,
      };
      // From the start, so that every tab adds the note under the same id if it comes too late. Two
      // tabs that go on from the same draft write different texts, so each needs an id of its own.
      const isSameWriter = known?.origin?.writer === note.origin?.writer;
      const addedAs = known !== undefined && isSameWriter ? known.addedAs : this.#ports.newId();
      // Only a round with names compares them after the reveal, so no other one keeps earlier texts.
      const kept = names === 'shown' ? note : without(note, 'sent');
      return { ...kept, names, createdAt, addedAs };
    });
    if (put.length === 0) return;
    for (const note of put) {
      this.#waiting.set(note.draft.id, note);
      this.#postponed.delete(note.draft.id);
    }
    this.#ports.store({ put });
    for (const note of put) this.#ports.send(note);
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
  async #surroundings(
    load: typeof importTextField = importTextFieldSoon,
  ): Promise<HiddenNoteSurroundings> {
    const { textFieldFrom } = await load();
    return { order: orderBetween(highestOrder(this.view), null), textField: textFieldFrom };
  }
}

function lateNote(
  id: Id,
  { id: round, names }: RoundInfo,
  { x, y, format, scale, color }: ObjectOf<'note'>['props'],
  { content, addedAs }: { readonly content: OwnText['content']; readonly addedAs: Id },
): StoredHiddenNote {
  const look = { format, scale, color };
  const draft = { round, id, version: 1, place: { x, y }, look, content };
  return { draft, wasSaved: false, names, createdAt: Date.now(), addedAs };
}

/** Without a known round nobody may learn more than after an anonymous one. */
const strictest = { names: 'anonymous' } as const;

function isLocked(result: TransactionResult): boolean {
  return result.status === 'rejected' && result.reason === 'locked_by_round';
}
