import {
  can,
  createBoardClient,
  createHistory,
  emptyTextField,
  joinOutcomes,
  limits,
  plainText,
  needsDecision,
  objectIdOf,
  reverseOperations,
  textOf,
  type BoardClient,
  type BoardDocument,
  type BoardView,
  type DocumentView,
  type Entry,
  type History,
  type Aside,
  type HistoryAction,
  type Id,
  type KeptText,
  type Operation,
  type Outcome,
  type Overruled,
  type OwnText,
  type Point,
  type Presence,
  type PresentPerson,
  type QueuedTransaction,
  type RejectReason,
  type Right,
  type ResultsMessage,
  type ServerMessage,
  type TextChange,
  type TransactionResult,
  type WritingPhase,
} from '@zukumi/model';
import type * as textFormat from '@zukumi/model/text';
import { adopt, newNote } from './adoption';
import {
  LiveConnection,
  type ConnectionState,
  type FinalReason,
  type OpenSocket,
} from './live-connection';
import type { MissingPicture } from '../media/picture-uploads';
import type * as hiding from '../rounds/hidden-writing';
import type { HiddenWriting } from '../rounds/hidden-writing';
import type { LateStep } from '../rounds/late-note';
import { PresentPeople } from './present-people';
import type { ServerClock } from '../workshop/server-clock';
import type { HiddenStorage, StoredHiddenNote } from '../rounds/hidden-storage';
import type { QueueChange, QueueStorage, StoredText } from './queue-storage';
import type { HistoryStore } from './tab-history';
import { untilLoaded, type AskAgain } from '../loading/retry';
import { offlineAfter, saveStatus, type SaveStatus } from './save-status';
import { transactionParts } from './transaction-parts';

/** Loaded only when it is needed, because it is large. */
export type TextTools = Pick<typeof textFormat, 'contentUpdate' | 'replaceRanges'>;

export interface SessionPorts {
  /** What waits here belongs to this person and must never be sent for another one. */
  readonly person: Id;
  readonly storage: QueueStorage;
  /** Apart from the queue, so that nothing hidden is ever sent as an ordinary change. */
  readonly hiddenStorage: HiddenStorage;
  readonly openSocket: OpenSocket;
  loadDocument(): Promise<BoardDocument>;
  /** What only a round needs. The first picture does without it. */
  loadHiding(): Promise<Pick<typeof hiding, 'HiddenWriting'>>;
  /** Only after a second failure. The board goes on working meanwhile, but without a connection. */
  readonly askAgain: AskAgain;
  explainRefusal(): Promise<FinalReason | null>;
  readonly historyStore: HistoryStore;
  /** Tells when everybody sees what the server has announced for later. */
  readonly clock: Pick<ServerClock, 'at'>;
  newId(): Id;
  random(): number;
}

/** Everything the page shows about the connection. Replaced as a whole when something changes. */
export interface SessionState {
  readonly connection: ConnectionState;
  readonly status: SaveStatus;
  /** Objects with changes the server has not confirmed. */
  readonly waitingObjects: number;
  readonly right: Right;
  readonly people: readonly PresentPerson[];
  readonly keptTexts: readonly StoredText[];
  readonly overruled: readonly Overruled[];
  /** Too old to be sent without asking. */
  readonly undecided: readonly QueuedTransaction[];
  /** Hidden notes that came after the reveal. */
  readonly lateNotes: readonly StoredHiddenNote[];
}

/** What the workshop and the views of others need to know. The board itself does without it. */
export type WorkshopMessage =
  | Extract<
      ServerMessage,
      {
        type:
          | 'workshop'
          | 'summoned'
          | 'moderation_requested'
          | 'vote_progress'
          | 'round_progress'
          | 'own_hidden_notes';
      }
    >
  /** A new connection, with the time of the server. */
  | { readonly type: 'connected'; readonly serverTime: string }
  /** The person has voted in another tab. */
  | { readonly type: 'own_votes_changed' }
  /** Somebody has reacted to a note. */
  | { readonly type: 'reactions_changed' }
  /** Somebody has reported an object or dealt with a report. */
  | { readonly type: 'reports_changed' }
  /** Somebody has hidden something from others or shown it again. */
  | { readonly type: 'withheld_changed' };

export type TalkMessage = Extract<ServerMessage, { type: 'threads' | 'notified' }>;

export interface SessionEvents {
  /** The whole document is new. */
  loaded(view: DocumentView): void;
  changed(ids: ReadonlySet<Id>): void;
  /** Undo would now take back something else than before. */
  stepped(): void;
  stateChanged(state: SessionState): void;
  /** Someone else has changed this many objects. */
  othersChanged(count: number): void;
  /** Name or language of the board have changed. */
  boardChanged(): void;
  workshopMessage(message: WorkshopMessage): void;
  /** About comments and notifications. */
  talkMessage(message: TalkMessage): void;
  rejected(reason: RejectReason): void;
  /** A picture was refused, because the server does not have it any more. */
  pictureMissing(picture: MissingPicture): void;
  /** A round began while something was on its way. It goes on hidden. */
  hidden(notes: number): void;
  /** The person has added something during a round that everybody sees at once. */
  addedOpenly(): void;
  /** The server has put own hidden notes somewhere else. */
  placed(notes: ReadonlySet<Id>): void;
  /** Everybody sees these now. */
  revealed(notes: ReadonlySet<Id>): void;
  /** Own notes now lie among all others, and nothing may tell which ones they are. */
  unnamed(notes: ReadonlySet<Id>): void;
  /** Changes can no longer be kept for later. */
  storageFailed(): void;
}

export interface Gesture {
  readonly operations: readonly Operation[];
  readonly selectBefore?: readonly Id[];
  readonly selectAfter?: readonly Id[];
  readonly texts?: readonly OwnText[];
  /** Nothing of it counts if somebody else has deleted one of these in the meantime. */
  readonly onlyIf?: readonly Id[];
  /** Typing without leaving the field is one step for undo. */
  readonly phase?: WritingPhase;
  /** Texts changed in one go instead of being typed, for undo. */
  readonly contents?: readonly TextChange[];
  readonly aside?: Aside;
}

const presencePause = 50;
const retryAfter = 2_000;
const pauseBeforeRetry = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, retryAfter);
  });
const savedAtOnce: Extract<TransactionResult, { status: 'accepted' }> = {
  transaction: '',
  status: 'accepted',
  seq: 0,
  overruled: [],
  previous: {},
};
const idle: Presence = { pointer: null, selection: [], writing: null, moving: null };

/** Objects the server has made for the person. */
interface Arrival {
  readonly objects: readonly Id[];
  readonly resolve: () => void;
}

/** One open board: what the person sees, what waits and who else is there. */
export class BoardSession {
  state: SessionState;
  readonly #ports: SessionPorts;
  readonly #events: SessionEvents;
  readonly #client: BoardClient = createBoardClient({ now: () => Date.now() });
  readonly #connection: LiveConnection;
  readonly #people: PresentPeople;
  /** What only this person sees, with the own hidden notes. */
  readonly view: DocumentView;
  /** There before the connection is, so that no message can arrive without it. */
  #hidden: HiddenWriting | null = null;
  #mayConnect = false;
  #isStopped = false;
  readonly #renamed = new Map<Id, Id>();
  #history: History;
  #textTools: TextTools | null = null;
  #epoch: Id | null = null;
  #saving: Promise<void> = Promise.resolve();
  /** Whether the browser has stored the latest change of the queue. */
  #stored: Promise<boolean> = Promise.resolve(true);
  #lostAt: number | null = null;
  #wasOffline = false;
  #presence: Presence = idle;
  #isQuiet = false;
  #ownConnection: Id | null = null;
  #presenceTimer: ReturnType<typeof setTimeout> | undefined;
  #statusTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the oldest character was typed that is no change yet. */
  #unsentSince: number | null = null;
  /** What replaced texts were written in. Their last version is kept, earlier ones still wait. */
  readonly #replaced = new Set<string>();
  /** Transactions the server makes for this person. */
  readonly #expected = new Set<Id>();
  #arriving: Arrival[] = [];
  readonly #reveals = new Set<ReturnType<typeof setTimeout>>();
  #revealed: ReadonlySet<Id> = new Set();

  constructor(ports: SessionPorts, events: SessionEvents, right: Right) {
    this.#ports = ports;
    this.#events = events;
    this.#history = createHistory(ports.historyStore.read());
    this.#people = new PresentPeople(() => {
      this.#update({ people: this.#people.list });
    });
    const shown = (): DocumentView => this.#hidden?.view ?? this.#client;
    this.view = {
      get size() {
        return shown().size;
      },
      get: (id) => shown().get(id),
      ids: () => shown().ids(),
    };
    this.#connection = new LiveConnection({
      openSocket: ports.openSocket,
      explainRefusal: () => ports.explainRefusal(),
      random: () => ports.random(),
      stand: () => this.#client.stand,
      receive: (message) => {
        this.#receive(message);
      },
      stateChanged: (state) => {
        this.#connectionChanged(state);
      },
    });
    this.state = {
      connection: this.#connection.state,
      status: 'saved',
      waitingObjects: 0,
      right,
      people: [],
      keptTexts: [],
      overruled: [],
      undecided: [],
      lateNotes: [],
    };
  }

  /** What the last round has shown to everybody, if it was seen here. */
  get revealed(): ReadonlySet<Id> {
    return this.#revealed;
  }

  /** Whether only the person can see the note. */
  isHidden(note: Id): boolean {
    return this.#hidden?.has(note) === true;
  }

  /**
   * Shows the board with everything that still waits. Whatever the person does counts from then on,
   * although the connection comes later.
   */
  async start(): Promise<void> {
    const [document, { queued, texts }, hidden] = await Promise.all([
      this.#ports.loadDocument(),
      this.#ports.storage.load(),
      this.#ports.hiddenStorage.load(),
    ]);
    this.#lostAt = Date.now();
    this.#update({ keptTexts: texts });
    this.#load(document, queued);
    void untilLoaded(
      () => this.#connectWith(hidden),
      (hasFailedBefore) =>
        hasFailedBefore && !this.#isStopped ? this.#ports.askAgain(true) : pauseBeforeRetry(),
    )();
  }

  /** Nothing leaves or arrives before hidden notes can be told apart from all others. */
  async #connectWith(stored: readonly StoredHiddenNote[]): Promise<void> {
    if (this.#isStopped) return;
    this.#hidden = this.#hideWith(await this.#ports.loadHiding());
    await this.#hidden.open(stored);
    if (this.#isStopped) return;
    this.#mayConnect = true;
    this.#connection.connect();
  }

  #hideWith({ HiddenWriting }: Pick<typeof hiding, 'HiddenWriting'>): HiddenWriting {
    return new HiddenWriting({
      board: this.#client,
      clock: this.#ports.clock,
      newId: () => this.#ports.newId(),
      send: (note) => {
        this.#connection.send({ type: 'hidden_note', note });
      },
      store: (change) => {
        void this.#saveNext(() => this.#ports.hiddenStorage.save(change));
        this.#update({});
      },
      changed: (ids) => {
        if (ids.size > 0) this.#events.changed(ids);
      },
      placed: (ids) => {
        this.#events.placed(ids);
      },
      refused: (text, cause) => {
        this.keepText(text, cause);
        this.#forgetOnceStored(text.object);
      },
      rejected: (cause) => {
        this.#events.rejected(cause);
      },
      unnamed: (notes) => {
        this.#forgetSelection(notes);
        this.#history.forget(notes);
        // The steps stored so far would still name them, even if the page breaks down now.
        this.#ports.historyStore.writeNow((most) => this.#history.serialize(most));
        this.#events.unnamed(notes);
      },
      late: (note, step) => {
        void this.#settleLate(note, step);
      },
    });
  }

  /** For whatever the server says. */
  get #hiding(): HiddenWriting {
    if (this.#hidden === null) throw new Error('Nothing can arrive before the connection');
    return this.#hidden;
  }

  /** The network is back or the person has signed in again. */
  reconnect(): void {
    if (this.#mayConnect) this.#connection.connect();
  }

  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#presenceTimer);
    clearTimeout(this.#statusTimer);
    for (const timer of this.#reveals) clearTimeout(timer);
    this.#connection.stop();
    this.#ports.historyStore.close();
    void this.#saving.finally(() => {
      this.#ports.storage.close();
      this.#ports.hiddenStorage.close();
    });
  }

  perform({
    operations,
    selectBefore = [],
    selectAfter = [],
    texts = [],
    phase,
    onlyIf,
    contents = [],
    aside,
  }: Gesture): void {
    if (operations.length === 0 && aside === undefined) return;
    if (!this.#mayEdit) {
      // The right can go while somebody writes. What they have typed until then stays theirs.
      for (const text of texts) this.keepText(text, 'forbidden');
      return;
    }
    this.#history.record({
      ...reverseOperations(operations, this.view),
      selectBefore: [...selectBefore],
      selectAfter: [...selectAfter],
      ...(phase !== undefined && { text: phase }),
      ...(contents.length > 0 && { contents: [...contents] }),
      ...(aside !== undefined && { aside }),
    });
    this.#events.stepped();
    this.#submit(operations, texts, onlyIf);
  }

  /**
   * What is needed to change texts without a field open for them. Has to be there before a gesture
   * names changed texts, because undo cannot wait for it.
   */
  async textTools(): Promise<TextTools> {
    this.#textTools ??= await import('@zukumi/model/text');
    return this.#textTools;
  }

  /** The server is about to change the board for this person, so nobody else has done it. */
  expect(transaction: Id): void {
    this.#expected.add(transaction);
  }

  /** Waits until new objects of the server are on the board. They count as one own step. */
  takeOver(objects: readonly Id[]): Promise<void> {
    return new Promise((resolve) => {
      this.#arriving.push({ objects, resolve });
      this.#recordArrived();
    });
  }

  /** Saves text that undo or redo has brought back. The history knows the step already. */
  applyText(operations: readonly Operation[], texts: readonly OwnText[]): void {
    if (operations.length === 0 || !this.#mayEdit) return;
    this.#submit(operations, texts);
  }

  /** Keeps a text the person was writing when its object or its place in the object has gone. */
  keepText(text: OwnText, cause: KeptText['cause']): void {
    if (cause === 'text_replaced' && text.basis !== undefined)
      this.#replaced.add(placeOfBasis(text));
    this.#keep([{ ...text, cause, at: Date.now() }]);
  }

  /** Whether a change that names the picture has no answer yet. */
  isWaitingFor(media: Id): boolean {
    return [...this.#client.pending, ...this.state.undecided].some((queued) =>
      picturesIn(queued).some((picture) => picture.media === media),
    );
  }

  /** Whether the server has not confirmed yet that the object exists. */
  isUnsaved(object: Id): boolean {
    return this.#client.pending.some(({ transaction }) =>
      transaction.operations.some((each) => each.op === 'create' && each.object === object),
    );
  }

  /** Whether nobody has ever put anything on this board, also not and taken it away again. */
  get isUntouched(): boolean {
    return this.#client.stand.seq === 0 && this.view.size === 0;
  }

  undo(): HistoryAction | null {
    return this.#apply('undo');
  }

  redo(): HistoryAction | null {
    return this.#apply('redo');
  }

  /**
   * While quiet, nobody learns where the person works. Afterwards only what the person does anew is
   * told, because everything else has come from this time.
   */
  setQuiet(isQuiet: boolean): void {
    if (this.#isQuiet === isQuiet) return;
    this.#isQuiet = isQuiet;
    this.#presence = idle;
  }

  showPresence(change: Partial<Presence>): void {
    if (this.#isQuiet) return;
    // A laser pointer only belongs to the place it was told with.
    const { laser, ...before } = this.#presence;
    const isStill = laser === true && !('pointer' in change);
    this.#presence = { ...before, ...(isStill && { laser }), ...change };
    this.#presenceTimer ??= setTimeout(() => {
      this.#presenceTimer = undefined;
      this.#sendPresence();
    }, presencePause);
  }

  /** Something has been typed that is no change yet, so not everything is saved. */
  markUnsent(isUnsent: boolean): void {
    if ((this.#unsentSince !== null) === isUnsent) return;
    this.#unsentSince = isUnsent ? Date.now() : null;
    this.#update({});
  }

  /** Calls everybody to the given place. The server ignores it without control of the workshop. */
  summon(view: BoardView): void {
    this.#connection.send({ type: 'summon', view });
  }

  /** Applies an old change to the board of today. Loads the text format only when it is needed. */
  async adopt(transaction: Id, place: Point): Promise<void> {
    const { textUpdateFrom } = await import('@zukumi/model/text');
    const queued = this.state.undecided.find((item) => item.transaction.id === transaction);
    if (queued === undefined || !this.#mayEdit) return;
    const { operations, texts } = adopt(queued, {
      view: this.view,
      renamed: this.#renamed,
      place,
      newId: () => this.#ports.newId(),
      textUpdate: textUpdateFrom,
    });
    this.discard(transaction);
    this.perform({ operations, texts });
  }

  discard(transaction: Id): void {
    const undecided = this.state.undecided.filter((item) => item.transaction.id !== transaction);
    this.#update({ undecided });
    this.#store({ remove: [transaction] });
  }

  /** Puts a kept text back on the board as a new note. */
  async insertText(id: Id, place: Point): Promise<void> {
    const { textUpdateFrom } = await import('@zukumi/model/text');
    const kept = this.state.keptTexts.find((text) => text.id === id);
    // Without the right nothing would be saved, and forgetting the text would lose it.
    if (kept === undefined || !this.#mayEdit) return;
    const object = this.#ports.newId();
    const update = textUpdateFrom(kept.content, emptyTextField(object));
    this.perform({
      operations: [
        newNote(object, place, this.view),
        { op: 'text', object, field: 'text', generation: object, update },
      ],
      texts: [{ object, field: 'text', content: kept.content }],
      selectAfter: [object],
    });
    this.forgetText(id);
  }

  /** The person does not need the text any more. */
  forgetText(id: Id): void {
    this.#update({ keptTexts: this.state.keptTexts.filter((text) => text.id !== id) });
    this.#store({ forget: [id] });
  }

  /** The person has decided about a hidden note that came after the reveal. */
  forgetLate(id: Id): void {
    this.#stopAsking(id);
    void this.#saveNext(() => this.#ports.hiddenStorage.save({ remove: [id] }));
  }

  #stopAsking(id: Id): void {
    this.#update({ lateNotes: this.state.lateNotes.filter(({ draft }) => draft.id !== id) });
  }

  /** The text of the hidden note has gone to the queue. Until it is safe there, the note stays. */
  #forgetOnceStored(id: Id): void {
    const isStored = this.#stored;
    this.#stopAsking(id);
    void this.#saveNext(async () => {
      if (!(await isStored)) return;
      // The person may have gone on writing meanwhile.
      if (this.#hidden?.waiting.includes(id) === true) return;
      await this.#ports.hiddenStorage.save({ remove: [id] });
    });
  }

  /** Whether an earlier attempt has put the late note on the board, although its answer was lost. */
  isAdded({ addedAs }: StoredHiddenNote): boolean {
    return addedAs !== null && this.view.get(addedAs) !== undefined;
  }

  /** The server no longer takes the note, so the person can only keep its text. */
  keepLate({ draft: { id, content } }: StoredHiddenNote): void {
    if (content !== null) this.keepText({ object: id, field: 'text', content }, 'too_late');
    this.#forgetOnceStored(id);
  }

  acknowledgeOverruled(): void {
    this.#update({ overruled: [] });
  }

  get #ownView(): Pick<BoardClient, 'get' | 'pending'> {
    return { get: (id) => this.view.get(id), pending: this.#client.pending };
  }

  get #mayEdit(): boolean {
    return can(this.state.right, 'edit_objects');
  }

  #load(document: BoardDocument, waiting: readonly QueuedTransaction[]): void {
    const now = Date.now();
    const isOld = (item: QueuedTransaction) => needsDecision(item, document.epoch, now);
    if (this.#epoch !== null && this.#epoch !== document.epoch) this.#history = createHistory();
    this.#epoch = document.epoch;
    const known = new Set(this.state.undecided.map(({ transaction }) => transaction.id));
    const undecided = waiting.filter(isOld).filter(({ transaction }) => !known.has(transaction.id));
    this.#update({ undecided: [...this.state.undecided, ...undecided] });
    const outcome = this.#client.load(
      document,
      waiting.filter((item) => !isOld(item)),
    );
    this.#events.loaded(this.view);
    this.#take(outcome);
  }

  #submit(
    operations: readonly Operation[],
    texts: readonly OwnText[],
    onlyIf: readonly Id[] = [],
  ): void {
    // Until the round is known, the server refuses what has to be hidden, and it goes on hidden then.
    const { open, hidden } = this.#hidden?.take(operations, texts) ?? {
      open: operations,
      hidden: [],
    };
    // Nobody else can change hidden notes, so for undo they count as saved from the start.
    if (hidden.length > 0) this.#history.settle({ id: '', operations: [...hidden] }, savedAtOnce);
    const isHiding = this.#hidden?.isHiding === true;
    if (isHiding && open.some(({ op }) => op === 'create')) this.#events.addedOpenly();
    const named = onlyIf.filter((id) => !this.isHidden(id));
    const condition = named.length === 0 ? {} : { onlyIf: named };
    const parts = transactionParts(open).map((part) => {
      const named = new Set(part.map(({ object }) => object));
      return this.#client.submit(
        { id: this.#ports.newId(), operations: part, ...condition },
        texts.filter(({ object }) => named.has(object)),
        this.#connection.state.type === 'live',
      );
    });
    if (parts.length > 0) {
      this.#store({ put: parts.map(({ queued }) => queued) });
      this.#take(joinOutcomes(parts.map(({ outcome }) => outcome)));
    }
    this.#send();
  }

  #apply(direction: 'undo' | 'redo'): HistoryAction | null {
    const action = this.#history[direction](this.#ownView);
    if (action?.type === 'operations') {
      action.aside?.[direction]();
      const operations = [...action.operations, ...this.#textOperations(action.texts)];
      if (operations.length > 0) this.#submit(operations, action.texts);
    }
    this.#storeHistory();
    if (action !== null) this.#events.stepped();
    return action;
  }

  #textOperations(texts: readonly OwnText[]): Operation[] {
    return texts.map(({ object, field, content }): Operation => {
      const target = this.view.get(object);
      const text = target && textOf(target, field);
      if (text === undefined || this.#textTools === null)
        throw new Error('Undo names a text that cannot be changed');
      const update = this.#textTools.contentUpdate(text, content);
      return { op: 'text', object, field, generation: text.generation, update };
    });
  }

  #receive(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        this.#ownConnection = message.connection;
        // In another tab somebody else may have signed in, whom the server now takes this one for.
        if (
          message.people.some((each) => this.#isOwn(each) && each.account !== this.#ports.person)
        ) {
          this.#connection.end('signed_out');
          break;
        }
        this.#update({ right: message.right });
        this.#events.workshopMessage({ type: 'connected', serverTime: message.serverTime });
        this.#people.replace(message.people.filter((person) => !this.#isOwn(person)));
        break;
      case 'entries':
        this.#people.receive(message.entries);
        this.#countOthers(message.entries);
        this.#take(this.#client.receive(message));
        break;
      case 'catch_up':
        this.#take(this.#client.receive(message));
        break;
      case 'results':
        this.#receiveResults(message);
        break;
      case 'hidden_results':
        this.#hiding.receiveResults(message.results);
        break;
      case 'presence':
        this.#people.update({
          ...message,
          joined: message.joined.filter((person) => !this.#isOwn(person)),
        });
        break;
      case 'access':
        this.#update({ right: message.right });
        break;
      case 'changed':
        if (message.area === 'board') this.#events.boardChanged();
        if (message.area === 'own_votes') {
          this.#events.workshopMessage({ type: 'own_votes_changed' });
        }
        if (message.area === 'reactions') {
          this.#events.workshopMessage({ type: 'reactions_changed' });
        }
        if (message.area === 'reports') {
          this.#events.workshopMessage({ type: 'reports_changed' });
        }
        if (message.area === 'withheld') {
          this.#events.workshopMessage({ type: 'withheld_changed' });
        }
        break;
      case 'workshop':
        this.#hiding.setRound(message.state.round);
        this.#events.workshopMessage(message);
        break;
      case 'own_hidden_notes':
        void this.#hiding.receiveOwn(message);
        this.#events.workshopMessage(message);
        break;
      case 'round_progress':
      case 'summoned':
      case 'moderation_requested':
      case 'vote_progress':
        this.#events.workshopMessage(message);
        break;
      case 'threads':
      case 'notified':
        this.#events.talkMessage(message);
        break;
      case 'reload':
        void this.#reload();
        break;
      case 'alive':
      case 'bye':
        break;
    }
    // The greeting comes first, the state turns live right after it.
    if (message.type === 'results') this.#send();
  }

  /** The pictures of every waiting change, where the person sees them now. */
  #picturesInView(): Map<Id, (MissingPicture & { readonly isDeleted: boolean })[]> {
    const inView = ({ isNew, ...picture }: PictureUse) => {
      const image = this.view.get(picture.object);
      if (image?.kind !== 'image') return { ...picture, box: null, isDeleted: true };
      const { x, y, width, height } = image.props;
      return { ...picture, box: isNew ? { x, y, width, height } : null, isDeleted: false };
    };
    return new Map(
      this.#client.pending.map((queued) => [queued.transaction.id, picturesIn(queued).map(inView)]),
    );
  }

  /** What a round has refused goes on hidden instead of counting as lost. */
  #receiveResults(message: ResultsMessage): void {
    const hiding = this.#hiding;
    const { adopted, rest } = hiding.adoptRefused(message.results, this.#client.pending);
    // Before the refused changes are taken back, because then their objects are gone.
    const pictures = this.#picturesInView();
    const outcome = this.#client.receive(message);
    // The server names one object, but refuses the whole change.
    const missing = outcome.rejected.flatMap(({ reason, transaction, object }) => {
      const together = pictures.get(transaction) ?? [];
      const isPicture = together.some((picture) => picture.object === object);
      return reason === 'invalid' && isPicture ? together : [];
    });
    const isOpen = ({ object }: { readonly object?: Id }) =>
      object === undefined || !hiding.has(object);
    const kept = outcome.keptTexts.filter(isOpen);
    const lost = kept.filter(
      (text) => text.cause !== 'locked_by_round' || !hiding.continueText(text),
    );
    const moved = adopted + kept.length - lost.length;
    this.#take({
      ...outcome,
      keptTexts: lost,
      overruled: outcome.overruled.filter(isOpen),
      rejected: outcome.rejected.filter(
        (result) =>
          isOpen(result) &&
          (moved === 0 || result.reason !== 'locked_by_round') &&
          !missing.some(({ object }) => object === result.object),
      ),
    });
    for (const { isDeleted, ...picture } of missing) {
      if (!isDeleted) this.#events.pictureMissing(picture);
    }
    if (moved > 0) this.#events.hidden(moved);
    this.#submit(rest.operations, rest.texts);
  }

  /** The others are in view, and a version of the person came too late for that. */
  async #settleLate(note: StoredHiddenNote, step: LateStep): Promise<void> {
    const { id, content } = note.draft;
    if (step.type === 'ask') {
      const others = this.state.lateNotes.filter(({ draft }) => draft.id !== id);
      const kept = { ...note, addedAs: note.addedAs ?? this.#ports.newId() };
      this.#update({ lateNotes: [...others, kept] });
      void this.#saveNext(() => this.#ports.hiddenStorage.save({ put: [kept] }));
      return;
    }
    if (step.type === 'delete') this.perform({ operations: [{ op: 'delete', object: id }] });
    if (content !== null) {
      const text = { object: id, field: 'text', content };
      if (step.type === 'keep') this.keepText(text, step.cause);
      if (step.type === 'replace') {
        const { textUpdateFrom } = await import('@zukumi/model/text');
        const field = step.note.texts.text ?? emptyTextField(id);
        const { generation } = field;
        const update = textUpdateFrom(content, field);
        this.perform({
          operations: [{ op: 'text', object: id, field: 'text', generation, update }],
          texts: [text],
        });
      }
    }
    this.#forgetOnceStored(id);
  }

  #recordArrived(): void {
    const isThere = (id: Id) => this.view.get(id) !== undefined;
    const arrived = this.#arriving.filter(({ objects }) => objects.every(isThere));
    this.#arriving = this.#arriving.filter((each) => !arrived.includes(each));
    for (const { objects, resolve } of arrived) {
      this.#recordCreated(objects);
      resolve();
    }
  }

  #recordCreated(objects: readonly Id[]): void {
    const created = objects.flatMap((id) => this.view.get(id) ?? []);
    const operations = created.map(
      // Kind and properties belong together, which the compiler cannot follow here.
      ({ id, kind, props }) => ({ op: 'create', object: id, kind, props }) as Operation,
    );
    this.#history.record({
      ...reverseOperations(operations, this.view),
      selectBefore: [],
      selectAfter: [...objects],
    });
    const seq = Math.max(...created.map(({ createdSeq }) => createdSeq));
    this.#history.settle({ id: '', operations }, { ...savedAtOnce, seq });
    this.#storeHistory();
    this.#events.stepped();
  }

  #countOthers(entries: readonly Entry[]): void {
    const own = new Set([
      ...this.#client.pending.map(({ transaction }) => transaction.id),
      ...this.#expected,
    ]);
    const objects = entries
      // The end of a round says itself that all notes are there.
      .filter(({ transaction, shownAt }) => !own.has(transaction) && shownAt === undefined)
      .flatMap(({ operations }) => operations.map(objectIdOf))
      .filter((id) => !this.isHidden(id));
    if (objects.length > 0) this.#events.othersChanged(new Set(objects).size);
  }

  /** The server tells everyone the same, also about the own connection. */
  #isOwn({ connection }: PresentPerson): boolean {
    return connection === this.#ownConnection;
  }

  /** Everything about these notes that the next message would tell the others. */
  #forgetSelection(notes: ReadonlySet<Id>): void {
    const { selection, writing, moving } = this.#presence;
    this.#presence = {
      ...this.#presence,
      selection: selection.filter((id) => !notes.has(id)),
      writing: writing !== null && notes.has(writing) ? null : writing,
      moving: moving !== null && moving.objects.some((id) => notes.has(id)) ? null : moving,
    };
  }

  /** Names at most as many objects as the server accepts. More would end the connection. */
  #sendPresence(): void {
    const { selection, moving, writing, ...rest } = this.#presence;
    // Only the own person has these, so naming one would name its writer.
    const isOpen = (id: Id) => !this.isHidden(id);
    const some = (ids: readonly Id[]) => ids.filter(isOpen).slice(0, limits.presenceObjects);
    this.#connection.send({
      type: 'presence',
      presence: {
        ...rest,
        writing: writing !== null && isOpen(writing) ? writing : null,
        selection: some(selection),
        moving: moving && { ...moving, objects: some(moving.objects) },
      },
    });
  }

  /** Too far behind for a difference. Waiting changes move on top of the new document. */
  async #reload(): Promise<void> {
    this.#connection.stop();
    try {
      this.#load(await this.#ports.loadDocument(), this.#client.pending);
      this.#connection.connect();
    } catch {
      // The next greeting asks for the document again.
      this.#connection.startOver();
    }
  }

  #connectionChanged(connection: ConnectionState): void {
    if (connection.type === 'live') {
      this.#lostAt = null;
      this.#update({ connection });
      this.#sendPresence();
      this.#send();
      this.#hiding.sendWaiting();
      return;
    }
    if (this.state.connection.type === 'live') {
      this.#client.connectionLost();
      this.#people.replace([]);
    }
    const isSilent = connection.type === 'waiting' && connection.isSilent === true;
    // The silence was longer than a short gap, so the person learns of it at once.
    this.#lostAt ??= Date.now() - (isSilent ? offlineAfter : 0);
    this.#update({ connection });
  }

  #send(): void {
    if (this.#connection.state.type !== 'live') return;
    for (let batch = this.#client.nextBatch(); batch !== null; batch = this.#client.nextBatch()) {
      this.#connection.send({ type: 'transactions', transactions: batch });
    }
  }

  #take({ changed, settled, requeued, overruled, rejected, keptTexts, held }: Outcome): void {
    if (held !== null) this.#revealAt(held.until);
    for (const { transaction, result } of settled) this.#history.settle(transaction, result);
    const remove = settled.map(({ transaction }) => transaction.id);
    const unknown = keptTexts.filter((text) => !this.#replaced.has(placeOfBasis(text)));
    if (remove.length > 0 || requeued.length > 0 || unknown.length > 0) {
      this.#keep(unknown, { put: requeued, remove });
    }
    this.#update({ overruled: [...this.state.overruled, ...overruled] });
    if (changed.size > 0) this.#events.changed(changed);
    this.#recordArrived();
    for (const { reason } of rejected) this.#events.rejected(reason);
    this.#storeHistory();
  }

  /** Everybody sees it in the same moment, whenever it has arrived. */
  #revealAt(until: string): void {
    const moment = Date.parse(until);
    const timer = setTimeout(
      () => {
        this.#reveals.delete(timer);
        this.#hidden?.shown();
        const outcome = this.#client.release(moment);
        this.#revealed = outcome.changed;
        this.#take(outcome);
        this.#events.revealed(outcome.changed);
      },
      moment - this.#ports.clock.at(Date.now()),
    );
    this.#reveals.add(timer);
  }

  /**
   * A text only takes the place of an earlier one it contains. Everything else stays until the person
   * has inserted or discarded it.
   */
  #keep(texts: readonly KeptText[], change: QueueChange = {}): void {
    const keep = texts.map((text) => ({ ...text, id: this.#ports.newId() }));
    const isReplaced = (old: StoredText) =>
      texts.some(
        ({ object, field, content }) =>
          object === old.object &&
          field === old.field &&
          plainText(content).includes(plainText(old.content)),
      );
    const forget = this.state.keptTexts.filter(isReplaced).map(({ id }) => id);
    const rest = this.state.keptTexts.filter((old) => !isReplaced(old));
    // Together, so that a refused text is never in neither place.
    this.#store({ ...change, keep, forget });
    this.#update({ keptTexts: [...rest, ...keep] });
  }

  #storeHistory(): void {
    this.#ports.historyStore.write((most) => this.#history.serialize(most));
  }

  #store(change: QueueChange): void {
    this.#stored = this.#saveNext(() => this.#ports.storage.save(change));
  }

  /** Begins at once, because the page may close any moment. The storage keeps the order. */
  #saveNext(save: () => Promise<void>): Promise<boolean> {
    const saved = save().then(
      () => true,
      () => {
        this.#events.storageFailed();
        return false;
      },
    );
    this.#saving = Promise.all([this.#saving, saved]).then(() => undefined);
    return saved;
  }

  #update(change: Partial<SessionState>): void {
    clearTimeout(this.#statusTimer);
    const now = Date.now();
    const { pending } = this.#client;
    const hidden = this.#hidden?.waiting ?? [];
    const since = [
      pending[0]?.createdAt ?? null,
      this.#hidden?.waitingSince ?? null,
      this.#unsentSince,
    ].filter((time) => time !== null);
    const isLive = this.#connection.state.type === 'live';
    if (this.#lostAt !== null && now >= this.#lostAt + offlineAfter) this.#wasOffline = true;
    if (isLive && since.length === 0) this.#wasOffline = false;
    const { status, nextChange } = saveStatus(
      {
        isLive,
        lostAt: this.#lostAt,
        waitingSince: since.length === 0 ? null : Math.min(...since),
        wasOffline: this.#wasOffline,
      },
      now,
    );
    const objects = pending.flatMap(({ transaction }) =>
      transaction.operations.map(({ object }) => object),
    );
    this.state = {
      ...this.state,
      ...change,
      status,
      waitingObjects: new Set([...objects, ...hidden]).size,
    };
    this.#events.stateChanged(this.state);
    if (nextChange !== null) {
      this.#statusTimer = setTimeout(() => {
        this.#update({});
      }, nextChange - now);
    }
  }
}

interface PictureUse {
  readonly media: Id;
  readonly object: Id;
  readonly isNew: boolean;
}

/** Pictures a change puts on the board, with their objects. */
function picturesIn({ transaction }: QueuedTransaction): PictureUse[] {
  return transaction.operations.flatMap((operation) => {
    if (operation.op !== 'create' && operation.op !== 'set') return [];
    const { media } = operation.props as { readonly media?: Id };
    if (media === undefined) return [];
    return [{ media, object: operation.object, isNew: operation.op === 'create' }];
  });
}

function placeOfBasis({ object, field, basis = '' }: OwnText): string {
  return [object, field, basis].join(' ');
}
