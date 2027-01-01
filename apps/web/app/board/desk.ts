import {
  can,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type OwnText,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { BoardView, Incognito, ThreadAnchor, VisitedView } from '@zukumi/model/service';
import type { Engine, EngineState, Intent, OthersPointers } from '@zukumi/engine';
import type { BoardSession } from '../connection/board-session';
import type { Gesture, SessionEvents, SessionState } from '../connection/session-contract';
import { followSaving, savingChanged } from '../connection/saved-objects';
import { textChanges } from '../connection/text-changes';
import { withNewRanks } from '../frames/frame-order';
import { viewOfRect, visibleRect, type CanvasSize } from '../rounds/visible-rect';
import { overlaps } from '../selection/bar-place';
import { isSimilarCanvas, lyingIn } from './opening';
import { showReadably, showUpToFullSize } from './readable';
import { tellListener } from './tell-listener';

type CommitIntent = Extract<Intent, { type: 'commit' }>;
type WriteIntent = Extract<Intent, { type: 'write' }>;
type MenuIntent = Extract<Intent, { type: 'menu' }>;
type OfferIntent = Extract<Intent, { type: 'offer_target' }>;
type CheckIntent = Extract<Intent, { type: 'check' }>;

export interface DeskListener extends Pick<
  SessionEvents,
  | 'boardChanged'
  | 'workshopMessage'
  | 'talkMessage'
  | 'rejected'
  | 'pictureMissing'
  | 'hidden'
  | 'addedOpenly'
  | 'placed'
  | 'revealed'
  | 'unnamed'
  | 'stepped'
  | 'storageFailed'
  | 'othersChanged'
> {
  engineChanged: (state: EngineState) => void;
  sessionChanged: (state: SessionState) => void;
  /** The person has changed something with a gesture or a command. */
  /** With the number of connectors that are deleted along with what they were at. */
  committed: (operations: readonly Operation[], connectorsAlong?: number) => void;
  /** Own objects that undo leaves alone, because someone else has worked on them. */
  kept: (objects: readonly Id[]) => void;
  /** The board looks different, by whomever. */
  changed: (ids: ReadonlySet<Id>) => void;
  /** All that was typed in one go is taken back or repeated. */
  revertText: (phase: Id, direction: 'undo' | 'redo') => void;
  write: (intent: WriteIntent) => void;
  stopWriting: () => void;
  /** The object of a link is not on the board. */
  linkBroken: () => void;
  menu: (intent: MenuIntent) => void;
  /** A connector ends where nothing is. */
  offerTarget: (intent: OfferIntent) => void;
  /** Somebody wants room where nothing can move. */
  nothingBeyond: (axis: 'x' | 'y') => void;
  /** The person wants to comment on something. */
  comment: (anchor: ThreadAnchor) => void;
  pin: (pin: Id) => void;
  /** Without consent nothing happens until somebody deletes the objects after all. */
  mayDelete: (objects: readonly BoardObject[]) => boolean;
  /** An item of a check list is done, or open again. */
  check: (intent: CheckIntent) => void;
  /** The person has pressed the name of whoever takes care of an object, or pulls it off. */
  chooseAssignee: (intent: Extract<Intent, { type: 'choose_assignee' }>) => void;
  takeAssignee: (intent: Extract<Intent, { type: 'take_assignee' }>) => void;
  /** A figure was dropped on something its person shall take care of. */
  give: (person: Id, object: Id) => void;
  /** The page has asked for objects, and the person means this one. */
  pick: (object: Id) => void;
  /** Copies were laid down, this far from the objects. */
  duplicate: (objects: readonly Id[], by: Point) => void;
}

type Person = SessionState['people'][number];

export interface DeskOptions {
  createEngine: (handlers: {
    onIntent: (intent: Intent) => void;
    onState: (state: EngineState) => void;
  }) => Engine;
  openSession: (events: SessionEvents) => Promise<BoardSession>;
  /** The name next to the pointer of somebody else. */
  nameOf: (person: Person) => string;
  /** The object the address points at. */
  readonly linked: Id | null;
  /** Where the person was last time. */
  readonly lastView: VisitedView | null;
  /** How large the canvas is now. */
  canvasSize: () => CanvasSize;
  saveView: (view: BoardView) => void;
  readonly listener: DeskListener;
}

export interface PointerChoice {
  readonly showOwn: boolean;
  readonly others: OthersPointers;
}

export type PreviewSource = 'arrange' | 'figure' | 'grid' | 'hidden' | 'list' | 'pictures';

const viewPause = 2_000;

/** Joins the canvas with the board behind it. Knows neither pages nor texts. */
export class Desk {
  readonly engine: Engine;
  engineState: EngineState | null = null;
  readonly #options: DeskOptions;
  #session: BoardSession | null = null;
  #sessionState: SessionState | null = null;
  readonly #previews = new Map<PreviewSource, readonly BoardObject[]>();
  #pointers: PointerChoice = { showOwn: true, others: 'moving' };
  #incognito: Pick<Incognito, 'unnamedBy'> | null = null;
  #hasView = false;
  #hasObstacles = false;
  /** The first view and how to fit it again, as long as bars may still cover a part of it. */
  #fittedWithoutBars: { readonly view: BoardView; readonly fit: () => void } | null = null;
  #hasUnsavedView = false;
  #viewTimer: ReturnType<typeof setTimeout> | undefined;
  #isStopped = false;
  /** Commands of the page from before the board was there. */
  readonly #early: (() => void)[] = [];
  /** The person has answered that everything selected shall go. */
  #isConfirmed = false;

  constructor(options: DeskOptions) {
    this.#options = options;
    this.engine = options.createEngine({
      onIntent: (intent) => {
        this.#follow(intent);
      },
      onState: (state) => {
        this.#engineChanged(state);
      },
    });
  }

  /** The round that keeps the name from what is made now. */
  get unnamedBy(): Id | undefined {
    return this.#incognito?.unnamedBy;
  }

  get session(): BoardSession | null {
    return this.#session;
  }

  /** Fails if the board cannot be loaded. */
  async open(): Promise<void> {
    const { listener } = this.#options;
    const session = await this.#options.openSession({
      loaded: (view, ids) => {
        const isFirst = !this.#hasView;
        this.engine.setDocument(view);
        this.#showStart(view);
        // The first time, all of it has just been taken in.
        if (!isFirst) this.engine.invalidate(ids);
        if (ids.size > 0) listener.changed(ids);
      },
      changed: (ids) => {
        this.engine.invalidate(ids);
        listener.changed(ids);
      },
      stateChanged: (state) => {
        this.#sessionChanged(state);
      },
      stepped: listener.stepped,
      othersChanged: listener.othersChanged,
      boardChanged: listener.boardChanged,
      rejected: listener.rejected,
      pictureMissing: listener.pictureMissing,
      workshopMessage: listener.workshopMessage,
      talkMessage: listener.talkMessage,
      hidden: listener.hidden,
      addedOpenly: listener.addedOpenly,
      placed: listener.placed,
      revealed: listener.revealed,
      unnamed: listener.unnamed,
      storageFailed: listener.storageFailed,
    });
    this.#session = session;
    // The page may have been left while the board was loading.
    if (this.#isStopped) {
      session.stop();
      return;
    }
    followSaving(session);
    session.setIncognito(this.#incognito);
    if (this.engineState !== null) session.showPresence({ view: this.engineState.goal });
    this.#saveVisit();
    for (const carryOut of this.#early.splice(0)) carryOut();
  }

  close(): void {
    this.#isStopped = true;
    clearTimeout(this.#viewTimer);
    this.#saveView();
    followSaving(null);
    this.#session?.stop();
    this.engine.destroy();
  }

  /** Areas of the canvas that bars cover. They may become known only after the board has opened. */
  setObstacles(rects: readonly Rect[]): void {
    this.engine.setObstacles(rects);
    if (rects.length === 0) return;
    this.#hasObstacles = true;
    const fitted = this.#fittedWithoutBars;
    this.#fittedWithoutBars = null;
    // Whoever has moved the view already keeps it.
    if (fitted !== null && isSameView(fitted.view, this.engine.camera.view)) {
      this.engine.camera.atOnce(fitted.fit);
    }
  }

  /** Leads to the object of a link, or says that it is gone. */
  showLinked(object: Id, view = this.#session?.view): boolean {
    if (view?.get(object) === undefined) {
      this.#options.listener.linkBroken();
      return false;
    }
    this.engine.camera.show([object]);
    this.engine.select([object]);
    this.engine.focus();
    return true;
  }

  /** Everything, or the given objects, but never so small that nobody can read them. */
  showReadably(target: 'all' | readonly Id[], view = this.#session?.view): void {
    const ids = target === 'all' ? [...(view?.ids() ?? [])] : target;
    showReadably(this.engine.camera, target, {
      objects: ids.flatMap((id) => view?.get(id) ?? []),
      boundsOf: (id) => this.engine.bounds(id),
      canvas: this.#options.canvasSize(),
    });
  }

  /** Shows objects only this person can see, for example before they are saved. Every source only replaces its own. */
  preview(source: PreviewSource, objects: readonly BoardObject[]): void {
    this.#previews.set(source, objects);
    this.engine.setPreview([...this.#previews.values()].flat());
  }

  /**
   * Changes the board with a command of the page. Without anything to select, the selection stays as
   * the person has made it. Then the next character still belongs to the chosen object. A change that
   * had to wait names the round it was made in.
   */
  perform(
    operations: readonly Operation[],
    select?: readonly Id[],
    texts: readonly OwnText[] = [],
    unnamedBy?: Id,
  ): void {
    this.#carryOut(operations, select, { texts, onlyIf: [], contents: [], unnamedBy });
  }

  #carryOut(
    operations: readonly Operation[],
    select: readonly Id[] | undefined,
    around: Required<Pick<Gesture, 'texts' | 'onlyIf' | 'contents'>> & Pick<Gesture, 'unnamedBy'>,
    connectorsAlong?: number,
  ): void {
    if (operations.length === 0) return;
    const session = this.#session;
    if (session === null) {
      this.#early.push(() => {
        this.#carryOut(operations, select, around, connectorsAlong);
      });
      return;
    }
    const { view } = session;
    const selected = this.engineState?.selection ?? [];
    session.perform({
      operations: withNewRanks(operations, () =>
        [...view.ids()].flatMap((id) => view.get(id) ?? []),
      ),
      selectBefore: selected,
      selectAfter: select ?? selected,
      ...around,
    });
    if (select !== undefined) this.engine.select(select);
    this.#options.listener.committed(operations, connectorsAlong);
  }

  /** For a change that takes a moment before it can be made. */
  async prepare(work: Promise<void>): Promise<void> {
    await (this.#session?.prepare(work) ?? work);
  }

  /** Deletes objects after the person has been asked. */
  delete(objects: readonly Id[]): void {
    this.#isConfirmed = true;
    this.engine.select(objects);
    this.engine.run({ type: 'delete' });
    this.#isConfirmed = false;
  }

  undo(): boolean {
    return this.#revert('undo');
  }

  redo(): boolean {
    return this.#revert('redo');
  }

  choosePointers(choice: PointerChoice): void {
    this.#pointers = choice;
    if (!choice.showOwn) this.#session?.showPresence({ pointer: null });
    this.engine.update({ pointers: choice.others });
  }

  /** While nobody may learn who works where. */
  setIncognito(mode: Pick<Incognito, 'unnamedBy'> | null): void {
    this.#incognito = mode;
    this.#session?.setIncognito(mode);
  }

  #commit({ operations, select, onlyIf, texts = [], connectorsAlong }: CommitIntent): void {
    const session = this.#session;
    if (session === null || texts.length === 0) {
      const around = { texts: [], onlyIf: onlyIf ?? [], contents: [] };
      this.#carryOut(operations, select, around, connectorsAlong);
      return;
    }
    // Once somebody can write, the tools are there, and the change still shows with the next picture.
    const work = session.textTools().then((tools) => {
      const written = textChanges(texts, session.view, tools);
      const all = [...operations, ...written.operations];
      this.#carryOut(all, select, { texts, onlyIf: onlyIf ?? [], contents: written.contents });
    });
    void this.prepare(work);
  }

  /** Only the engine knows at every moment what is selected, so its own operations are looked at. */
  #isHeldBack(operations: readonly Operation[]): boolean {
    const deleted = operations.flatMap(({ op, object }) =>
      op === 'delete' ? (this.#session?.view.get(object) ?? []) : [],
    );
    if (deleted.length === 0 || this.#isConfirmed) return false;
    return !this.#options.listener.mayDelete(deleted);
  }

  #follow(intent: Intent): void {
    if (intent.type === 'commit') {
      if (!this.#isHeldBack(intent.operations)) this.#commit(intent);
    } else if (intent.type === 'presence') this.#showOwn(intent);
    else tellListener(this.#options.listener, intent);
  }

  #showOwn({ pointer, isPointing, moving }: Extract<Intent, { type: 'presence' }>): void {
    // Whoever draws with the laser wants to be seen, and only as long as they draw.
    const isShown = this.#pointers.showOwn || isPointing;
    this.#session?.showPresence({
      pointer: isShown ? pointer : null,
      ...(isPointing && { laser: true }),
      moving,
    });
  }

  /** Selects what the step was about and brings it into view. */
  #revert(direction: 'undo' | 'redo'): boolean {
    const session = this.#session;
    const action = session?.[direction]() ?? null;
    if (session === null || action === null) return false;
    if (action.type === 'text') this.#options.listener.revertText(action.phase, direction);
    else {
      const select = action.select.filter((id) => session.view.get(id) !== undefined);
      this.engine.select(select);
      const [first] = select;
      if (first !== undefined) this.engine.camera.ensureVisible(first);
      if (action.keptObjects.length > 0) this.#options.listener.kept(action.keptObjects);
    }
    return true;
  }

  #engineChanged(state: EngineState): void {
    const before = this.engineState;
    this.engineState = state;
    if (before?.selection !== state.selection) {
      this.#session?.showPresence({ selection: [...state.selection] });
    }
    if (before?.goal !== state.goal) this.#session?.showPresence({ view: state.goal });
    if (before === null) this.#saveView();
    else if (this.#hasView && before.goal !== state.goal) {
      this.#saveViewSoon();
    }
    this.#options.listener.engineChanged(state);
  }

  #sessionChanged(state: SessionState): void {
    const before = this.#sessionState;
    this.#sessionState = state;
    savingChanged();
    if (before?.right !== state.right) {
      this.engine.update({ readOnly: !can(state.right, 'edit_objects') });
    }
    if (before?.people !== state.people) this.engine.setPeople(this.#shown(state.people));
    this.#options.listener.sessionChanged(state);
  }

  #shown(people: SessionState['people']): SessionState['people'] {
    return people.map((person) => ({
      ...person,
      name: this.#options.nameOf(person),
    }));
  }

  /** Only once: a board that is loaded again must not move under the person. */
  #showStart(view: DocumentView): void {
    if (this.#hasView) return;
    this.#hasView = true;
    this.engine.camera.atOnce(() => {
      this.#lookAtStart(view);
    });
  }

  #lookAtStart(view: DocumentView): void {
    const { linked, lastView } = this.#options;
    if (linked !== null && this.showLinked(linked, view)) return;
    if (lastView === null) {
      this.#fitStart(() => {
        this.showReadably('all', view);
      });
      return;
    }
    const { size, ...place } = lastView;
    const canvas = this.#options.canvasSize();
    if (size === undefined || isSimilarCanvas(size, canvas)) {
      this.engine.camera.jumpTo(place);
      return;
    }
    // On a canvas of another kind the same zoom would show far too little or far too much.
    const seen = visibleRect(place, size);
    const boundsOf = (id: Id) => this.engine.bounds(id);
    const objects = lyingIn(seen, view.ids(), boundsOf);
    const isEmpty = [...view.ids()].every((id) => {
      const rect = boundsOf(id);
      return rect === null || !overlaps(rect, seen);
    });
    if (isEmpty) {
      // Nothing to fit. Fitting the bare area would zoom out a little further with every change.
      this.engine.camera.jumpTo(place);
      return;
    }
    this.#fitStart(() => {
      if (objects.length === 0) this.engine.camera.jumpTo(viewOfRect(seen, canvas));
      else showUpToFullSize(this.engine.camera, objects);
    });
  }

  #fitStart(fit: () => void): void {
    fit();
    if (!this.#hasObstacles) this.#fittedWithoutBars = { view: this.engine.camera.view, fit };
  }

  /** The overview wants to know about every visit at once, also if the person only looks. */
  #saveVisit(): void {
    // Without a first picture yet, the engine reports its view in a moment.
    this.#hasUnsavedView = this.engineState === null;
    // It has just been moved to the start, which it reports with the next picture. A tab closed before
    // that must not forget the place of the last visit.
    if (this.engineState !== null) this.#options.saveView(this.engine.camera.view);
  }

  #saveViewSoon(): void {
    this.#hasUnsavedView = true;
    clearTimeout(this.#viewTimer);
    this.#viewTimer = setTimeout(() => {
      this.#saveView();
    }, viewPause);
  }

  #saveView(): void {
    if (!this.#hasUnsavedView || this.engineState === null) return;
    this.#hasUnsavedView = false;
    this.#options.saveView(this.engineState.goal);
  }
}

function isSameView(a: BoardView, b: BoardView): boolean {
  return a.zoom === b.zoom && a.center.x === b.center.x && a.center.y === b.center.y;
}
