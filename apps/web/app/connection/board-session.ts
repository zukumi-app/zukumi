import {
  can,
  createBoardClient,
  type BoardClient,
  type BoardDocument,
  type DocumentView,
  type HistoryAction,
  type Id,
  type KeptText,
  type Operation,
  type OwnText,
  type Point,
  type Presence,
  type QueuedTransaction,
  type Right,
} from '@zukumi/model';
import type { BoardView, Incognito } from '@zukumi/model/service';
import { untilLoaded } from '../loading/retry';
import type { StoredHiddenNote } from '../rounds/hidden-storage';
import type * as hidingModule from '../rounds/hidden-writing';
import type { HiddenWriting } from '../rounds/hidden-writing';
import { ArrivingMessages } from './arriving-messages';
import { currentView } from './current-view';
import { hidingPorts } from './hiding-ports';
import { LateNotes } from './late-notes';
import { LeftWork } from './left-work';
import { LiveConnection, type ConnectionState } from './live-connection';
import { OwnChanges } from './own-changes';
import { OwnPresence } from './own-presence';
import { OwnSteps } from './own-steps';
import { PresentPeople } from './present-people';
import { SafeKeeping } from './safe-keeping';
import type { QueueChange } from './queue-storage';
import type {
  Gesture,
  SessionEvents,
  SessionPorts,
  SessionState,
  TextTools,
} from './session-contract';
import { SessionStatus } from './session-status';
import { namesPicture, picturesIn } from './waiting-pictures';

const retryAfter = 2_000;
const pauseBeforeRetry = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, retryAfter);
  });

/** One open board: what the person sees, what waits and who else is there. */
export class BoardSession {
  readonly #ports: SessionPorts;
  readonly #events: SessionEvents;
  readonly #client: BoardClient = createBoardClient({ now: () => Date.now() });
  readonly #connection: LiveConnection;
  readonly #people: PresentPeople;
  readonly #status: SessionStatus;
  readonly #keeping: SafeKeeping;
  readonly #steps: OwnSteps;
  readonly #presence: OwnPresence;
  readonly #lateNotes: LateNotes;
  readonly #changes: OwnChanges;
  readonly #leftWork: LeftWork;
  readonly #messages: ArrivingMessages;
  /** What only this person sees, with the own hidden notes. */
  readonly view: DocumentView;
  /** There before the connection is, so that no message can arrive without it. */
  #hidden: HiddenWriting | null = null;
  #mayConnect = false;
  #isStopped = false;
  #epoch: Id | null = null;

  constructor(ports: SessionPorts, events: SessionEvents, right: Right) {
    this.#ports = ports;
    this.#events = events;
    this.view = currentView(() => this.#hidden?.view ?? this.#client);
    this.#steps = this.#createSteps();
    this.#people = new PresentPeople(() => {
      this.#status.update({ people: this.#people.list });
    });
    this.#connection = this.#createConnection();
    this.#status = this.#createStatus(right);
    this.#keeping = this.#createKeeping();
    this.#presence = new OwnPresence({
      send: (presence) => {
        this.#connection.send({ type: 'presence', presence });
      },
      isKeptBack: (object) => this.isHidden(object) || this.#changes.isUnnamed(object),
    });
    this.#lateNotes = new LateNotes({
      view: this.view,
      status: this.#status,
      keeping: this.#keeping,
      newId: () => ports.newId(),
      perform: (gesture) => {
        this.perform(gesture);
      },
    });
    this.#changes = this.#createChanges();
    this.#leftWork = this.#createLeftWork();
    this.#messages = this.#createMessages();
  }

  get state(): SessionState {
    return this.#status.state;
  }

  /** What the last round has shown to everybody, if it was seen here. */
  get revealed(): ReadonlySet<Id> {
    return this.#changes.revealed;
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
    this.#status.begin();
    this.#status.update({ keptTexts: texts });
    this.#load(document, queued);
    void untilLoaded(
      () => this.#connectWith(hidden),
      (hasFailedBefore) =>
        hasFailedBefore && !this.#isStopped ? this.#ports.askAgain(true) : pauseBeforeRetry(),
    )();
  }

  /** The network is back or the person has signed in again. */
  reconnect(): void {
    if (this.#mayConnect) this.#connection.reconnect();
  }

  stop(): void {
    this.#isStopped = true;
    this.#presence.stop();
    this.#status.stop();
    this.#changes.stop();
    this.#connection.stop();
    this.#ports.historyStore.close();
    this.#keeping.close();
  }

  perform(gesture: Gesture): void {
    this.#perform(gesture);
  }

  #perform(gesture: Gesture, replaced?: QueueChange): void {
    const { operations, texts = [], onlyIf, aside, unnamedBy } = gesture;
    if (operations.length === 0 && aside === undefined) return;
    if (!this.#mayEdit) {
      // The right can go while somebody writes. What they have typed until then stays theirs.
      for (const text of texts) this.keepText(text, 'forbidden');
      return;
    }
    this.#steps.record(gesture);
    this.#steps.sentAs(this.#changes.submit(operations, texts, { onlyIf, replaced, unnamedBy }));
  }

  /**
   * What is needed to change texts without a field open for them. Has to be there before a gesture
   * names changed texts, because undo cannot wait for it.
   */
  textTools(): Promise<TextTools> {
    return this.#steps.textTools();
  }

  /** The server is about to change the board for this person, so nobody else has done it. */
  expect(transaction: Id): void {
    this.#messages.expect(transaction);
  }

  /** Waits until new objects of the server are on the board. They count as one own step. */
  takeOver(objects: readonly Id[]): Promise<void> {
    return this.#steps.takeOver(objects);
  }

  /** Saves text that undo or redo has brought back. The history knows the step already. */
  applyText(operations: readonly Operation[], texts: readonly OwnText[]): void {
    if (operations.length === 0 || !this.#mayEdit) return;
    this.#changes.submit(operations, texts);
  }

  /** Keeps a text the person was writing when its object or its place in the object has gone. */
  keepText(text: OwnText, cause: KeptText['cause']): void {
    this.#keeping.keepText(text, cause);
  }

  /** Whether a change that names the picture has no answer yet. */
  isWaitingFor(media: Id): boolean {
    return namesPicture([...this.#client.pending, ...this.state.undecided], media);
  }

  /** Whether the browser has stored the latest change. */
  get stored(): Promise<boolean> {
    return this.#keeping.stored;
  }

  /** Resolves once the browser has stored every change until now, or the server has confirmed them. */
  whenSafe(): Promise<void> {
    return this.#keeping.whenSafe();
  }

  /** Whether the server has not confirmed yet that the object exists. */
  isUnsaved(object: Id): boolean {
    return this.#changes.isUnsaved(object);
  }

  /** Whether nobody has ever put anything on this board, also not and taken it away again. */
  get isUntouched(): boolean {
    return this.#client.stand.seq === 0 && this.view.size === 0;
  }

  undo(): HistoryAction | null {
    return this.#steps.apply('undo');
  }

  redo(): HistoryAction | null {
    return this.#steps.apply('redo');
  }

  /**
   * During it, nobody learns where the person works. Afterwards only what the person does anew is
   * told, because everything else has come from this time.
   */
  setIncognito(mode: Pick<Incognito, 'unnamedBy'> | null): void {
    this.#presence.setQuiet(mode !== null);
    this.#changes.setUnnamedBy(mode?.unnamedBy ?? null);
  }

  showPresence(change: Partial<Presence>): void {
    this.#presence.show(change);
    if (change.writing !== undefined) this.#hidden?.writingChanged();
  }

  /** Something has been typed that is no change yet, so not everything is saved. */
  markUnsent(isUnsent: boolean): void {
    this.#status.markUnsent(isUnsent);
  }

  /** Until the work is done, a change is still to come, so not everything is saved. */
  prepare(work: Promise<void>): Promise<void> {
    return this.#status.prepare(work);
  }

  /** Calls everybody to the given place. The server ignores it without control of the workshop. */
  summon(view: BoardView): void {
    this.#connection.send({ type: 'summon', view });
  }

  adopt(transaction: Id, place: Point): Promise<void> {
    return this.#leftWork.adopt(transaction, place);
  }

  /** Returns the pictures nothing waits for any more. */
  discard(transaction: Id): Id[] {
    const discarded = this.state.undecided.filter((each) => each.transaction.id === transaction);
    this.#leftWork.discard(transaction);
    const pictures = discarded.flatMap(picturesIn).map(({ media }) => media);
    return pictures.filter((media) => !this.isWaitingFor(media));
  }

  insertText(id: Id, place: Point): Promise<void> {
    return this.#leftWork.insertText(id, place);
  }

  /** The person does not need the text any more. */
  forgetText(id: Id): void {
    this.#keeping.forgetText(id);
  }

  /** The person has decided about a hidden note that came after the reveal. */
  forgetLate(id: Id): void {
    this.#keeping.forgetLate(id);
  }

  /** Whether an earlier attempt has put the late note on the board, although its answer was lost. */
  isAdded(note: StoredHiddenNote): boolean {
    return this.#lateNotes.isAdded(note);
  }

  /** The server no longer takes the note, so the person can only keep its text. */
  keepLate(note: StoredHiddenNote): void {
    this.#lateNotes.keep(note);
  }

  acknowledgeOverruled(): void {
    this.#status.update({ overruled: [] });
  }

  get #mayEdit(): boolean {
    return can(this.state.right, 'edit_objects');
  }

  #createSteps(): OwnSteps {
    return new OwnSteps({
      session: this.#ports,
      view: this.view,
      pending: () => this.#client.pending,
      submit: (operations, texts, step) => {
        this.#changes.submit(operations, texts, { step });
      },
      stepped: () => {
        this.#events.stepped();
      },
    });
  }

  #createConnection(): LiveConnection {
    return new LiveConnection({
      openSocket: this.#ports.openSocket,
      explainRefusal: () => this.#ports.explainRefusal(),
      random: () => this.#ports.random(),
      stand: () => this.#client.stand,
      receive: (message) => {
        this.#messages.receive(message);
      },
      stateChanged: (state) => {
        this.#connectionChanged(state);
      },
    });
  }

  #createStatus(right: Right): SessionStatus {
    const ports = {
      client: this.#client,
      hidden: () => this.#hidden,
      isLive: () => this.#connection.state.type === 'live',
      changed: (state: SessionState) => {
        this.#events.stateChanged(state);
      },
    };
    return new SessionStatus(ports, right, this.#connection.state);
  }

  #createKeeping(): SafeKeeping {
    return new SafeKeeping({
      session: this.#ports,
      status: this.#status,
      isStillWaiting: (note) => this.#hidden?.waiting.includes(note) === true,
      goOnWith: (notes) => void this.#hidden?.goOnWith(notes),
      failed: () => {
        this.#events.storageFailed();
      },
    });
  }

  #createChanges(): OwnChanges {
    return new OwnChanges({
      client: this.#client,
      connection: this.#connection,
      steps: this.#steps,
      keeping: this.#keeping,
      status: this.#status,
      presence: this.#presence,
      events: this.#events,
      clock: this.#ports.clock,
      newId: () => this.#ports.newId(),
      hidden: () => this.#hidden,
    });
  }

  #createLeftWork(): LeftWork {
    return new LeftWork({
      view: this.view,
      status: this.#status,
      keeping: this.#keeping,
      newId: () => this.#ports.newId(),
      mayEdit: () => this.#mayEdit,
      hasStopped: () => this.#isStopped,
      textTools: () => this.textTools(),
      perform: (gesture, replaced) => {
        this.#perform(gesture, replaced);
      },
    });
  }

  #createMessages(): ArrivingMessages {
    return new ArrivingMessages({
      person: this.#ports.person,
      client: this.#client,
      view: this.view,
      events: this.#events,
      status: this.#status,
      people: this.#people,
      hiding: () => this.#hiding,
      isHidden: (note) => this.isHidden(note),
      changes: this.#changes,
      leftWork: this.#leftWork,
      keeping: this.#keeping,
      reload: () => void this.#reload(),
      signedOut: () => {
        this.#connection.end('signed_out');
      },
    });
  }

  /** Nothing leaves or arrives before hidden notes can be told apart from all others. */
  async #connectWith(stored: readonly StoredHiddenNote[]): Promise<void> {
    if (this.#hasStopped()) return;
    this.#hidden = this.#hideWith(await this.#ports.loadHiding());
    await this.#hidden.open(stored);
    if (this.#hasStopped()) return;
    this.#mayConnect = true;
    this.#connection.connect();
  }

  #hasStopped(): boolean {
    return this.#isStopped;
  }

  #hideWith({ HiddenWriting }: Pick<typeof hidingModule, 'HiddenWriting'>): HiddenWriting {
    return new HiddenWriting(
      hidingPorts({
        client: this.#client,
        connection: this.#connection,
        keeping: this.#keeping,
        status: this.#status,
        events: this.#events,
        presence: this.#presence,
        steps: this.#steps,
        lateNotes: this.#lateNotes,
        clock: this.#ports.clock,
        newId: () => this.#ports.newId(),
      }),
    );
  }

  /** For whatever the server says. */
  get #hiding(): HiddenWriting {
    if (this.#hidden === null) throw new Error('Nothing can arrive before the connection');
    return this.#hidden;
  }

  #load(document: BoardDocument, waiting: readonly QueuedTransaction[]): void {
    if (this.#epoch !== null && this.#epoch !== document.epoch) this.#steps.startOver();
    this.#epoch = document.epoch;
    const old = this.#leftWork.setAside(waiting, document.epoch);
    const recent = waiting.filter(({ transaction }) => !old.has(transaction.id));
    const outcome = this.#client.load(document, recent);
    this.#events.loaded(this.view, outcome.changed);
    this.#changes.take({ ...outcome, changed: new Set() });
  }

  /** The board can stay open for longer than the server recognises a change. */
  #withdrawOld(): void {
    const { pending, stand } = this.#client;
    const old = this.#leftWork.setAside(pending, stand.epoch);
    if (old.size > 0) this.#changes.take(this.#client.withdraw(old));
  }

  /** Too far behind for a difference. Waiting changes move on top of the new document. */
  async #reload(): Promise<void> {
    this.#connection.stop();
    try {
      const document = await this.#ports.loadDocument();
      if (this.#isStopped) return;
      this.#load(document, this.#client.pending);
      this.#connection.connect();
    } catch {
      // The next greeting asks for the document again.
      if (!this.#isStopped) this.#connection.startOver();
    }
  }

  #connectionChanged(connection: ConnectionState): void {
    if (connection.type === 'live') {
      this.#status.connected(connection);
      this.#presence.send();
      this.#withdrawOld();
      this.#changes.send();
      this.#hiding.sendWaiting();
      return;
    }
    if (this.state.connection.type === 'live') {
      this.#client.connectionLost();
      this.#people.replace([]);
    }
    this.#status.disconnected(connection);
  }
}
