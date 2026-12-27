import {
  emptyTextField,
  limits,
  outerRect,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectKind,
  type Point,
  type PresentPerson,
  type Rect,
  type SearchHit,
} from '@zukumi/model';
import type { GridOptions } from '../arrange/grid.ts';
import { blockPlaces } from '../arrange/places.ts';
import type { Fit } from '../camera/view.ts';
import type {
  ArrangePlan,
  Badge,
  CameraControl,
  Command,
  Engine,
  EngineOptions,
  EngineSettings,
  ObjectTemplate,
  Pin,
  GridSession,
  RoomSession,
  Tool,
  WritingSession,
} from '../contract.ts';
import { clamp, intersects, moved, union } from '../geometry.ts';
import { holdsAnything } from '../kinds/holding.ts';
import { areLaterPartsHere, later, loadLaterParts } from '../later/index.ts';
import type { TableGrid } from '../kinds/table.ts';
import type { Mark } from '../render/encode.ts';
import { Graphics } from '../render/graphics.ts';
import { createPalette, type Palette } from '../render/palette.ts';
import { framePlaces, freePlaceNear, nextInSeries, takenPlaces } from '../scene/placement.ts';
import { inReadingOrder } from '../scene/reading-order.ts';
import { OpenScene, type SceneView } from '../scene/open-scene.ts';
import { Scene, type SceneObject } from '../scene/scene.ts';
import type { Guide } from '../snapping/snap.ts';
import { createBrowserMeasure, createWordSplitter, loadBoardFont } from '../text/index.ts';
import { insetOn, reachBelow } from './badge-place.ts';
import type { Decorations } from './decorations.ts';
import { rounded } from './commands.ts';
import { createElement } from './elements.ts';
import type { GuideLabels } from './guide-labels.ts';
import { Hand } from './hand.ts';
import type { Hits } from './hits.ts';
import { Interaction, type Surroundings } from './interaction.ts';
import { LayerStack } from './layers.ts';
import { glowOf, guideMarks, marksOf } from './marks.ts';
import { Mirror, type MirroredObject } from './mirror.ts';
import { ForeignMoves } from './others.ts';
import { loadMinimap } from '../minimap/load.ts';
import type { Overview } from './overview.ts';
import { Previews } from './previews.ts';
import { directionOfContent, Reports } from './reports.ts';
import { Selection } from './selection.ts';
import { LaterPart } from './later-part.ts';
import { loadLaterWork } from './load-later-work.ts';
import { loadTrails } from './load-trails.ts';
import type { Trails } from './trails.ts';
import { uncovered } from './uncovered.ts';
import { shownAt, Viewport } from './viewport.ts';
import { Writing } from './writing.ts';

const FIT_ALL: Fit = { margin: 90, maxZoom: 1 };
const FIT_SELECTION: Fit = { margin: 120, maxZoom: 1.5 };
/** Milliseconds per frame for laying out and for drawing texts, at rest and while something moves. */
const TEXT_BUDGET = 4;
const TEXT_BUDGET_IN_MOTION = 1;
/** The same for finding ways around obstacles. Until then a connector runs straight. */
const ROUTE_BUDGET = 3;
/** A longer gap means that nothing was drawn meanwhile, not that much time has passed. */
const LONGEST_FRAME = 50;
const MIRROR_DELAY = 150;
/** Taking in the change of so many objects has already held up the next picture. */
const MANY_OBJECTS = 1000;
const NOWHERE: Point = { x: 0, y: 0 };
const NO_MARKS: readonly Mark[] = [];
const FILLING = 'position:absolute;inset:0;overflow:hidden;';

/** Connects document, input and picture. Everything with rules of its own has its own module. */
export class Board implements Engine, Surroundings {
  readonly camera: CameraControl;
  readonly #host: HTMLElement;
  readonly #window: Window;
  readonly #root: HTMLElement;
  readonly #probe: HTMLElement;
  /** Signs of people and objects over the board, out of reach of the pointer. */
  readonly #overlay: HTMLElement;
  readonly #graphics: Graphics;
  readonly #mirror: Mirror;
  readonly #laterWork = new LaterPart(loadLaterWork);
  /** Null until somebody points with the laser. */
  #trails: Trails | null = null;
  #areTrailsRequested = false;
  /** Null until objects stand at equal distances. */
  #guideLabels: GuideLabels | null = null;
  /** Null until somebody searches. */
  #hits: Hits | null = null;
  readonly #isApart = (id: Id): boolean => this.#settings.apart?.has(id) === true;
  readonly #scene = new Scene(reportError, () => void this.#showMissing(), this.#isApart);
  readonly #viewport = new Viewport();
  /** Without what only this person sees. */
  readonly #openScene = new OpenScene(this.#scene, () => this.#settings.apart ?? null);
  readonly #selection = new Selection(this.#scene, this.#isApart);
  readonly #hand = new Hand();
  readonly #foreign = new ForeignMoves();
  readonly #interaction: Interaction;
  readonly #layers = new LayerStack();
  readonly #previews: Previews;
  readonly #reports: Reports;
  readonly #stop = new AbortController();
  #settings: EngineSettings;
  #palette: Palette;
  #document: DocumentView = { size: 0, get: () => undefined, ids: () => [] };
  #people: readonly PresentPerson[] = [];
  #shownPins: readonly Pin[] = [];
  #shownBadges: readonly Badge[] = [];
  #writing: Writing | null = null;
  #overview: Overview | null = null;
  #draft: BoardObject | null = null;
  /** The object under the pointer or in focus, as last seen. */
  /** On which something is about to be dropped. */
  #target: Id | null = null;
  /** Objects whose names are shown on hovering. */
  #named: readonly Id[] = [];

  #marks: { readonly causes: readonly unknown[]; readonly marks: readonly Mark[] } = {
    causes: [],
    marks: [],
  };

  readonly #options: Pick<EngineOptions, 'load' | 'onIntent'>;
  #decorations: Decorations | null = null;
  #areDecorationsRequested = false;
  #isFontReady = false;
  #isItalicRequested = false;
  #frame = 0;
  /** Whether the next picture is left out, so that the time for it does not come on top. */
  #isHeldUp = false;
  /** Never two in a row, as such changes can come faster than pictures. */
  #hasLeftOut = false;
  #lastFrame = 0;
  #pointerTimer = 0;
  #mirrorTimer = 0;

  constructor(options: EngineOptions) {
    const { host } = options;
    const document = host.ownerDocument;
    const window = document.defaultView;
    if (window === null) throw new Error('The host has to be in a window.');
    this.#settings = options;
    this.#options = options;
    this.#host = host;
    this.#window = window;
    this.#palette = createPalette(options.theme);
    this.#previews = new Previews(this.#scene, () => options.newId());
    this.#reports = new Reports(options);

    this.#root = createElement(
      document,
      `${FILLING}outline:none;touch-action:none;user-select:none;-webkit-user-select:none;`,
      { role: 'application', tabindex: '0' },
    );
    this.#probe = createElement(document, 'position:absolute;width:0;height:0;visibility:hidden;', {
      'aria-hidden': 'true',
    });
    host.append(this.#root, this.#probe);
    this.#graphics = new Graphics(this.#root, options.loadMedia, () => {
      this.#request();
    });
    this.#mirror = new Mirror(this.#root, (id) => {
      if (id === this.#selection.focus) return;
      this.#selection.follow(id);
      this.reveal(id);
      this.#request();
    });
    const people = createElement(document, `${FILLING}pointer-events:none;`, {
      'aria-hidden': 'true',
    });
    this.#root.append(people);
    this.#overlay = people;
    this.camera = this.#createCameraControl();

    this.#interaction = new Interaction(
      this.#root,
      options,
      {
        scene: this.#scene,
        viewport: this.#viewport,
        selection: this.#selection,
        hand: this.#hand,
        previews: this.#previews,
        laterWork: this.#laterWork,
      },
      this,
    );

    this.#applySettings();
    this.#setCaptionTools();
    this.#watchSize();
    this.#interaction.listen(host, this.#stop.signal);
    void this.#prepareText();
  }

  setDocument(view: DocumentView): void {
    // From now on somebody can change something.
    this.#laterWork.prepare();
    this.#document = view;
    this.#scene.load(view);
    this.#forgetMissing();
  }

  invalidate(ids: ReadonlySet<Id>): void {
    this.#isHeldUp ||= ids.size >= MANY_OBJECTS;
    this.#foreign.settle(ids, this.#document);
    this.#scene.refresh(ids);
    this.#forgetMissing();
  }

  /** For an object of a kind nobody has announced, for example from somebody else. */
  async #showMissing(): Promise<void> {
    try {
      await this.#load(loadLaterParts);
    } catch (error) {
      reportError(error);
      return;
    }
    if (!this.#stop.signal.aborted) this.invalidate(this.#scene.takeMissing());
  }

  #load<Part>(load: () => Promise<Part>): Promise<Part> {
    return this.#options.load?.(load) ?? load();
  }

  async #prepareDecorations(): Promise<void> {
    if (this.#areDecorationsRequested) return;
    this.#areDecorationsRequested = true;
    try {
      const { Decorations: Shown } = await this.#load(() => import('./decorations.ts'));
      if (this.#stop.signal.aborted) return;
      const isForFingers = this.#window.matchMedia('(pointer: coarse)').matches;
      const places = { host: this.#host, layer: this.#overlay };
      this.#decorations = new Shown(places, isForFingers, (pin) => {
        this.#options.onIntent({ type: 'pin', pin });
      });
      this.#decorate();
      this.#request();
    } catch (error) {
      // The next one asks again.
      this.#areDecorationsRequested = false;
      reportError(error);
    }
  }

  #decorate(): void {
    const { pins, badges, tags, pointers } = this.#decorations ?? {};
    const { theme } = this.#palette;
    pins?.update(this.#shownPins, theme);
    badges?.update(this.#shownBadges, theme);
    tags?.update(this.#people, this.#palette);
    if (pointers !== undefined) {
      pointers.trails = this.#trails;
      pointers.reducedMotion = this.#settings.reducedMotion;
    }
    this.#updatePointers();
  }

  setDraft(object: BoardObject | null): void {
    if (this.#draft !== null && this.#draft.id !== object?.id) {
      this.#scene.override(this.#draft.id, null);
    }
    this.#draft = object;
    this.#showDraft();
    this.#forgetMissing();
  }

  setPreview(objects: readonly BoardObject[]): void {
    this.#previews.announce(objects);
    this.#showDraft();
    this.#request();
  }

  /** Hidden while a preview lies over it. */
  #showDraft(): void {
    const draft = this.#draft;
    if (draft === null) return;
    const rect = outerRect(draft, (id) => this.#document.get(id));
    const { places } = this.#previews.announced;
    const isCovered = [...places.values()].some((place) => intersects(place, rect));
    this.#scene.override(draft.id, isCovered ? null : draft);
  }

  update(settings: Partial<EngineSettings>): void {
    const before = this.#settings;
    this.#settings = { ...before, ...settings };
    this.#applySettings();
    const { boardLanguage, hyphenate, labels, authors, figures } = this.#settings;
    const isSameForCaptions =
      boardLanguage === before.boardLanguage &&
      labels === before.labels &&
      authors === before.authors &&
      figures === before.figures;
    if (!isSameForCaptions) this.#setCaptionTools();
    if (this.#settings.pointers !== before.pointers) this.#updatePointers();
    if ((this.#settings.laser ?? null) === null) this.#stopPointing();
    if (boardLanguage !== before.boardLanguage || hyphenate !== before.hyphenate) {
      this.#setTextTools();
    }
    this.#request();
  }

  setPeople(people: readonly PresentPerson[]): void {
    this.#people = people;
    if (people.length > 0) void this.#prepareDecorations();
    if (people.some(({ presence }) => presence.laser === true)) this.#prepareTrails();
    const now = performance.now();
    this.#foreign.update(people, this.#document, now);
    this.#updatePointers();
    this.#decorations?.tags.update(people, this.#palette);
    this.#request();
  }

  #updatePointers(): void {
    const { pointers = 'moving' } = this.#settings;
    const people = pointers === 'hidden' ? [] : this.#people;
    const gatheredAt = typeof pointers === 'string' ? null : pointers;
    this.#decorations?.pointers.update(people, this.#palette, performance.now(), gatheredAt);
    if (pointers !== 'moving') this.#trails?.clear('others');
  }

  #prepareTrails(): void {
    if (this.#areTrailsRequested) return;
    this.#areTrailsRequested = true;
    loadTrails().then(
      ({ Trails: Shown }) => {
        this.#trails = new Shown(this.#overlay, this.#palette);
        if (this.#decorations !== null) this.#decorations.pointers.trails = this.#trails;
        this.#request();
      },
      () => {
        // The next one who points asks again.
        this.#areTrailsRequested = false;
      },
    );
  }

  #stopPointing(): void {
    if (this.#interaction.tool === 'laser') this.#interaction.setTool('select', false);
    this.#trails?.clear('own');
  }

  setPins(pins: readonly Pin[]): void {
    this.#shownPins = pins;
    if (pins.length > 0) void this.#prepareDecorations();
    this.#decorations?.pins.update(pins, this.#palette.theme);
    this.#request();
  }

  setBadges(badges: readonly Badge[]): void {
    this.#shownBadges = badges;
    if (badges.length > 0) void this.#prepareDecorations();
    this.#decorations?.badges.update(badges, this.#palette.theme);
    this.#request();
  }

  highlight(hits: readonly SearchHit[], current: number): void {
    if (this.#hits === null && hits.length > 0) this.#hits = new (later().Hits)();
    this.#hits?.show(hits, current);
    this.#request();
  }

  readingOrder(): readonly Id[] {
    const isUncovered = uncovered(this.#scene, this.#settings.slide);
    return inReadingOrder(this.#scene.layers.map(toMirrored))
      .filter(({ rect }) => isUncovered(rect))
      .map(({ id }) => id);
  }

  setObstacles(rects: readonly Rect[]): void {
    this.#viewport.setObstacles(rects);
  }

  setTool(tool: Tool, keep: boolean): void {
    if (tool === 'laser') this.#prepareTrails();
    this.#interaction.setTool(tool, keep);
    this.#request();
  }

  select(ids: readonly Id[]): void {
    this.#interaction.select(ids);
    this.#request();
  }

  run(command: Command): boolean {
    this.#request();
    return this.#interaction.run(command);
  }

  beginPlacing(template: ObjectTemplate, event: PointerEvent): void {
    this.#interaction.beginPlacing(template, event.pointerId);
    this.#request();
  }

  attachMinimap(canvas: HTMLCanvasElement): () => void {
    let overview: Overview | null = null;
    let isStopped = false;
    void loadMinimap().then(({ Overview }) => {
      if (isStopped) return;
      const shown = { people: this.#people, palette: this.#palette };
      overview = new Overview(canvas, this.#scene, this.#viewport, shown, (center) => {
        this.camera.jumpTo({ ...this.#viewport.camera.view, center });
      });
      this.#overview?.destroy();
      this.#overview = overview;
    });
    return () => {
      isStopped = true;
      overview?.destroy();
      if (this.#overview === overview) this.#overview = null;
    };
  }

  makeRoom(axis: 'x' | 'y'): RoomSession {
    return this.#interaction.makeRoom(axis);
  }

  formGrid(): GridSession | null {
    return this.#interaction.formGrid();
  }

  startConnecting(from: Id): void {
    this.#interaction.startConnecting(from);
    this.#request();
  }

  nextNotePlace(from: Id, direction: 'right' | 'below'): Point {
    const rect = this.bounds(from);
    if (rect === null) throw new Error('There is no such note.');
    const holder = this.#scene.get(this.#scene.get(from)?.object.props.parent ?? '');
    const frame = holder !== undefined && holdsAnything(holder.object) ? holder.rect : null;
    return nextInSeries(rect, direction, takenPlaces(this.#sceneFor('note').layers), frame);
  }

  freePlace(size: { width: number; height: number }, kind?: ObjectKind): Point {
    return freePlaceNear(this.#middleOfView, size, this.#takenByContent(kind));
  }

  freePlaceForFrames(size: { width: number; height: number }): Point {
    const { layers } = this.#sceneFor('frame');
    const taken = [...this.#takenByContent('frame'), ...framePlaces(layers)];
    return freePlaceNear(this.#middleOfView, size, taken);
  }

  sizeOf(object: BoardObject): { readonly width: number; readonly height: number } {
    return this.#scene.sizeOf(object);
  }

  /** The middle of what nothing covers, on the board. */
  get #middleOfView(): Point {
    const { camera } = this.#viewport;
    const { left, right, top, bottom } = camera.covered;
    return camera.toBoard({
      x: (left + camera.size.width - right) / 2,
      y: (top + camera.size.height - bottom) / 2,
    });
  }

  dropTargetAt(at: Point, kinds: readonly ObjectKind[]): { object: Id | null; at: Point } {
    const point = this.#viewport.camera.toBoard(at);
    const found = this.#openScene.objectAround(point, ({ kind }) => kinds.includes(kind));
    return { object: found?.object.id ?? null, at: point };
  }

  markTarget(object: Id | null): void {
    this.#target = object;
    this.#request();
  }

  gridPlaces(size: { width: number; height: number }, count: number, kind?: ObjectKind): Point[] {
    return blockPlaces(this.#middleOfView, size, count, this.#takenByContent(kind));
  }

  arrangeAsGrid(ids: readonly Id[], options: GridOptions): ArrangePlan {
    return later().gridPlan(new Set(ids), options, this.#openScene);
  }

  bounds(id: Id): Rect | null {
    return this.#scene.get(id)?.rect ?? null;
  }

  badgeReach(id: Id): number {
    const entry = this.#scene.get(id);
    return entry === undefined ? 0 : reachBelow(entry.object);
  }

  tableGrid(id: Id): TableGrid | null {
    const entry = this.#scene.get(id);
    return entry?.object.kind === 'table'
      ? later().gridOf(entry.object, this.#scene.sizesOf(entry))
      : null;
  }

  cardsTop(kanban: Id): number | null {
    const entry = this.#scene.get(kanban);
    if (entry?.object.kind !== 'kanban') return null;
    return later().kanbanLayoutOf(entry.object, this.#scene.sizesOf(entry)).cards;
  }

  middleOf(connector: Id): Rect | null {
    const entry = this.#scene.get(connector);
    return entry?.object.kind === 'connector' ? this.#scene.middleOf(entry) : null;
  }

  beginWriting(object: Id, field: string, { waits } = { waits: false }): WritingSession {
    this.#writing?.end();
    const text = this.#scene.get(object)?.object.texts[field] ?? emptyTextField(object);
    const writing = new Writing(
      { object, field, content: text.content },
      this.#scene,
      () => ({
        view: this.#viewport.pixels,
        palette: this.#palette,
        language: this.#settings.boardLanguage,
        offsetOf: (id) => this.#offsetOf(id),
      }),
      {
        onStart: () => {
          this.#request();
        },
        onEnd: () => {
          if (this.#writing !== writing) return;
          this.#writing = null;
          this.#scene.setWriting(null);
          this.#request();
        },
      },
      waits,
    );
    this.#writing = writing;
    this.#request();
    return writing;
  }

  focus(): void {
    const { focus } = this.#selection;
    const isSelected = focus !== null && this.#selection.has(focus);
    this.#focusMirror(this.#mirrored(focus), isSelected);
  }

  destroy(): void {
    this.#stop.abort();
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#pointerTimer);
    clearTimeout(this.#mirrorTimer);
    this.#overview?.destroy();
    this.#graphics.destroy();
    this.#root.remove();
    this.#decorations?.pins.destroy();
    this.#probe.remove();
  }

  // What acting on the board needs

  get settings(): EngineSettings {
    return this.#settings;
  }

  get document(): DocumentView {
    return this.#document;
  }

  get writing(): Id | null {
    return this.#writing === null || this.#writing.isWaiting ? null : this.#writing.object;
  }

  get draft(): Id | null {
    return this.#draft?.id ?? null;
  }

  reveal(object: Id): void {
    this.camera.ensureVisible(object);
  }

  showFocus(): void {
    this.focus();
  }

  changed(): void {
    this.#request();
  }

  point(places: readonly Point[]): void {
    const color = this.#settings.laser ?? null;
    if (color === null) return;
    for (const at of places) this.#trails?.draw(null, color, at, performance.now());
  }

  settled(): void {
    this.#report(this.#scene.within(this.#viewport.camera.visible));
  }

  // Settings and surroundings

  #applySettings(): void {
    const { theme, reducedMotion, labels, boardLanguage, readOnly, mayProtect } = this.#settings;
    if (this.#palette.theme !== theme) {
      this.#palette = createPalette(theme);
      if (this.#trails !== null) this.#trails.palette = this.#palette;
      this.#decorate();
    }
    this.#foreign.reducedMotion = reducedMotion;
    if (this.#decorations !== null) this.#decorations.pointers.reducedMotion = reducedMotion;
    this.#root.setAttribute('aria-label', labels.canvas);
    // Names of objects quote what people have written, so they are in the language of the board.
    this.#root.lang = boardLanguage;
    this.#scene.setMayProtect(mayProtect ?? false);
    if (readOnly) this.#interaction.abort();
  }

  #setCaptionTools(): void {
    const { boardLanguage, labels, authors, figures } = this.#settings;
    this.#scene.setCaptionTools({
      language: boardLanguage,
      personName: (account) => labels.personName?.(account) ?? null,
      figureOf: (person) => figures?.get(person) ?? null,
      noteAuthor: (note, account) => {
        if (authors === undefined || authors.display === 'never') return null;
        const isShown = authors.display === 'always' || this.#named.includes(note);
        return isShown ? (authors.names.get(account) ?? null) : null;
      },
    });
  }

  /** The foot of an object only has room for a short name. */
  #showFullName(): void {
    const person = this.#interaction.assigneeBelow;
    const name = person === null ? null : (this.#settings.labels.fullName?.(person) ?? null);
    if (this.#root.title !== (name ?? '')) this.#root.title = name ?? '';
  }

  /** Names shown on hovering follow what the person points at. */
  #followPointed(): void {
    const named = this.#interaction.pointedAt;
    const before = this.#named;
    if (named.length === before.length && named.every((id, at) => id === before[at])) return;
    this.#named = named;
    if (this.#settings.authors?.display !== 'on_hover') return;
    this.#scene.refreshCaptions([...before, ...named]);
  }

  async #prepareText(): Promise<void> {
    try {
      await loadBoardFont(this.#window.document);
    } catch (error) {
      // Another font is better than no text.
      reportError(error);
    }
    if (this.#stop.signal.aborted) return;
    this.#isFontReady = true;
    this.#setTextTools();
  }

  /** Until the files are there, another font stands in, and then all texts are laid out anew. */
  async #loadItalic(): Promise<void> {
    try {
      await loadBoardFont(this.#window.document, 'italic');
    } catch (error) {
      reportError(error);
      return;
    }
    if (!this.#stop.signal.aborted) this.#setTextTools();
  }

  #setTextTools(): void {
    if (!this.#isFontReady || !this.#graphics.hasText) return;
    const { boardLanguage, hyphenate } = this.#settings;
    const measure = createBrowserMeasure(this.#probe, this.#viewport.pixelRatio);
    this.#graphics.setMeasure(measure);
    this.#scene.setTextTools({
      measure,
      splitWord: createWordSplitter(boardLanguage, hyphenate),
      onItalic: () => {
        if (this.#isItalicRequested) return;
        this.#isItalicRequested = true;
        void this.#loadItalic();
      },
    });
    this.#previews.drawAgain();
    this.#request();
  }

  #watchSize(): void {
    const { signal } = this.#stop;
    const observer = new ResizeObserver(() => {
      this.#fitToHost();
    });
    observer.observe(this.#host);
    signal.addEventListener('abort', () => {
      observer.disconnect();
    });

    const watchPixelRatio = (): void => {
      this.#viewport.pixelRatio = this.#window.devicePixelRatio;
      const query = `(resolution: ${String(this.#viewport.pixelRatio)}dppx)`;
      this.#window.matchMedia(query).addEventListener(
        'change',
        () => {
          watchPixelRatio();
          this.#fitToHost();
          this.#setTextTools();
        },
        { once: true, signal },
      );
    };
    watchPixelRatio();
    this.#fitToHost();
  }

  #fitToHost(): void {
    this.#viewport.resize(this.#host.clientWidth, this.#host.clientHeight);
    const { width, height } = this.#viewport.pixels;
    // A resized canvas is empty until it is drawn again, so that must not wait for the next frame.
    if (this.#graphics.resize(width, height)) this.#draw(performance.now());
  }

  #forgetMissing(): void {
    this.#selection.forgetMissing();
    this.#interaction.forgetMissing();
    this.#request();
  }

  /** What a new object of the kind may depend on. */
  #sceneFor(kind: ObjectKind | undefined): SceneView {
    const isOwn = kind === 'note' && this.#settings.apart?.takesNotes === true;
    return isOwn ? this.#scene : this.#openScene;
  }

  /** An object nobody has written in yet gives way to what a person puts on the board. */
  #takenByContent(kind: ObjectKind | undefined): Rect[] {
    return takenPlaces(this.#sceneFor(kind).layers, this.#draft?.id);
  }

  // Camera

  #createCameraControl(): CameraControl {
    const { camera } = this.#viewport;
    const scene = this.#scene;
    const middle = (): Point => ({ x: camera.size.width / 2, y: camera.size.height / 2 });
    const rectOf = (target: 'all' | 'selection' | readonly Id[]): Rect | null => {
      if (target === 'all') return this.#scene.contentBounds();
      const ids = target === 'selection' ? this.#selection.ids : target;
      const { places } = this.#previews.announced;
      return union(ids.flatMap((id) => places.get(id) ?? this.#scene.shownFor(id)?.rect ?? []));
    };
    const request = (): void => {
      this.#request();
    };
    return {
      get view() {
        return camera.view;
      },
      jumpTo(view) {
        camera.view = view;
        request();
      },
      zoomBy(factor, anchor = middle()) {
        camera.zoom(factor, anchor);
        request();
      },
      resetZoom() {
        camera.zoom(1 / camera.view.zoom, middle());
        request();
      },
      show(target) {
        const rect = rectOf(target);
        if (rect === null) return;
        camera.fit(rect, target === 'all' ? FIT_ALL : FIT_SELECTION);
        request();
      },
      fill(object) {
        const rect = rectOf([object]);
        if (rect === null) return;
        camera.fill(rect);
        request();
      },
      include(ids, above) {
        const rect = rectOf(ids);
        if (rect === null) return;
        camera.include(rect, FIT_SELECTION.maxZoom, above);
        request();
      },
      showHit(hit) {
        const entry = scene.shownFor(hit.object);
        if (entry === undefined) return;
        const { rect, fit } = later().viewOfHit(hit, entry, scene, camera.view.zoom);
        if (fit !== null) camera.fit(rect, fit);
        // Who finds a word wants to read what stands around it.
        if (camera.hasRoomFor(entry.rect)) camera.reveal(entry.rect);
        else camera.include(rect, FIT_SELECTION.maxZoom);
        request();
      },
      ensureVisible(target, above) {
        const rect = typeof target === 'string' ? rectOf([target]) : target;
        if (rect === null) return;
        camera.reveal(rect, above);
        request();
      },
    };
  }

  // Picture

  #request(): void {
    if (this.#frame !== 0 || this.#stop.signal.aborted) return;
    this.#frame = requestAnimationFrame((time) => {
      this.#frame = 0;
      this.#hasLeftOut = this.#isHeldUp && !this.#hasLeftOut;
      this.#isHeldUp = false;
      if (!this.#hasLeftOut) {
        this.#draw(time);
        return;
      }
      // Signs of people that have just arrived would stand in the corner until then.
      this.#showPeople(0, time);
      this.#request();
    });
  }

  #draw(now: number): void {
    const elapsed = clamp(now - this.#lastFrame, 0, LONGEST_FRAME);
    this.#lastFrame = now;
    this.#interaction.wait(now);
    this.#viewport.watchZoom();
    const isInMotion = [
      this.#interaction.panAtEdge(elapsed),
      this.#foreign.advance(elapsed, now),
    ].includes(true);

    const isBusy = isInMotion || this.#interaction.isActive || !this.#viewport.isZoomSettled;
    const budget = isBusy ? TEXT_BUDGET_IN_MOTION : TEXT_BUDGET;
    this.#followPointed();
    this.#showFullName();
    this.#scene.setZoom(this.#viewport.camera.view.zoom);
    const isRouting = this.#scene.route(ROUTE_BUDGET);
    const visible = this.#scene.within(this.#viewport.camera.visible);
    const isLayingOut = this.#layOutTexts(visible, budget);
    const isTextWaiting = this.#paint(budget);
    const isGliding = this.#showPeople(elapsed, now);
    this.#writing?.follow();
    this.#overview?.draw(this.#people, this.#palette);
    this.#report(visible);
    this.#scheduleMirror();

    const isResting =
      !isInMotion &&
      !isRouting &&
      !isLayingOut &&
      !isTextWaiting &&
      !isGliding &&
      this.#viewport.isZoomSettled &&
      !this.#interaction.isWaiting;
    if (!isResting) this.#request();
  }

  /** Returns whether some visible texts still have to be laid out. */
  #layOutTexts(visible: readonly SceneObject[], budget: number): boolean {
    if (!this.#isFontReady) return false;
    const start = performance.now();
    return visible.some((entry) => this.#scene.layOut(entry) && performance.now() - start > budget);
  }

  /** Returns whether some visible texts still have to be drawn sharply. */
  #paint(textBudget: number): boolean {
    const { waiting } = this.#interaction;
    return this.#graphics.paint({
      view: this.#viewport.pixels,
      palette: this.#palette,
      layers: this.#layers.arrange({
        scene: this.#scene,
        held:
          this.#hand.held === null
            ? null
            : { ...this.#hand.held, offset: this.#interaction.carriedBy },
        foreign: this.#foreign.shown,
        expanded: this.#expanded,
        marks: this.#marksAtRest(),
        marquee: this.#interaction.marquee,
        guides: this.#gestureMarks(waiting?.guides ?? this.#interaction.guides),
        ghost:
          waiting === null
            ? null
            : { group: this.#previews.ghostOf(waiting.template), at: waiting.at },
        announced: this.#previews.announced,
        motionRevision: `${String(this.#hand.revision)} ${String(this.#foreign.revision)}`,
      }),
      paper: this.#settings.notePaper ?? 'flat',
      sharpen: this.#viewport.isZoomSettled,
      textBudget,
    });
  }

  #gestureMarks(guides: readonly Guide[]): readonly Mark[] {
    const { pixels, camera } = this.#viewport;
    const room = this.#interaction.roomMarks(camera.visible);
    const landings = this.#interaction.landingMarks;
    if (guides.length > 0 && areLaterPartsHere()) {
      this.#guideLabels ??= new (later().GuideLabels)(this.#overlay);
    }
    this.#guideLabels?.show(guides, this.#palette, (point) => shownAt(pixels, point));
    // Always the same without any, so that nothing is encoded again.
    if (guides.length + room.length + landings.length === 0) return NO_MARKS;
    return [...guideMarks(guides, camera.view.zoom), ...room, ...landings];
  }

  /** The object under the pointer or in focus, if it hides a part of its text. */
  get #expanded(): SceneObject | null {
    const id = this.#interaction.hovered ?? this.#selection.shownFocus;
    const entry = id === null ? undefined : this.#scene.get(id);
    if (entry === undefined || id === null) return null;
    // A longer sheet would push the name away that the person is about to press.
    if (this.#interaction.isOverAssignee) return null;
    const isBusy = this.#interaction.isActive || this.writing === id || this.#hand.holds(id);
    return !isBusy && this.#scene.hidesText(entry) ? entry : null;
  }

  #marksAtRest(): readonly Mark[] {
    const { ids, shownFocus } = this.#selection;
    const { places } = this.#previews.announced;
    const isIdle = this.#interaction.gesture === 'none' && !ids.some((id) => places.has(id));
    const resizable = isIdle ? this.#interaction.resizable : null;
    const scalable = isIdle ? (this.#interaction.scalable?.rect ?? null) : null;
    const { zoom } = this.#viewport.camera.view;
    const { docking, chosenEnd, chosenCaption } = this.#interaction;
    const connectionPoints = this.#interaction.connectionPoints.filter(
      ({ object }) => !places.has(object),
    );
    const target = this.#target ?? (docking?.at === null ? docking.object : null);
    const dock = docking?.at ?? null;
    const { splitting } = this.#interaction;
    const split = splitting === null ? undefined : this.#scene.get(splitting);
    const causes = [
      this.#scene.revision,
      this.#hand.revision,
      this.#foreign.revision,
      this.#people,
      this.#palette,
      ids,
      shownFocus,
      this.#hits?.revision,
      target,
      splitting,
      dock?.x,
      dock?.y,
      chosenEnd,
      chosenCaption,
      places,
      resizable,
      scalable === null ? null : Object.values(scalable).join(' '),
      // Only grips, connection points and a drawing depend on it.
      resizable === null && scalable === null && connectionPoints.length === 0 && !split
        ? null
        : zoom,
      connectionPoints.map(({ object }) => object).join(' '),
    ];
    if (causes.every((cause, index) => cause === this.#marks.causes[index])) {
      return this.#marks.marks;
    }
    // What is shown elsewhere for now leaves no empty outline behind.
    const isElsewhere = (id: Id): boolean =>
      this.#hand.holds(id) || this.#foreign.covers(id) || places.has(id);
    const entryOf = (id: Id): SceneObject | null =>
      isElsewhere(id) ? null : (this.#scene.get(id) ?? null);
    const found = this.#hits?.marks(this.#scene, entryOf) ?? [];
    const others = marksOf({
      selection: ids.flatMap((id) => entryOf(id) ?? []),
      focus: shownFocus === null ? null : entryOf(shownFocus),
      target: target === null ? null : entryOf(target),
      dock,
      resizable: resizable === null ? null : entryOf(resizable.object.id),
      middle: resizable === null ? null : this.#scene.bendPointOf(resizable.object),
      chosenEnd,
      chosenCaption,
      scalable,
      connectionPoints,
      people: this.#people,
      theme: this.#palette.theme,
      zoom,
      entryOf,
      sizesOf: (entry) => this.#scene.sizesOf(entry),
    });
    const glow = split === undefined ? [] : [glowOf(this.#scene.groupOf(split))];
    const marks = [...found, ...glow, ...others];
    this.#marks = { causes, marks };
    return marks;
  }

  /** How far an object is shown away from its place in the document. */
  #offsetOf(id: Id): Point {
    if (this.#hand.holds(id)) return this.#interaction.carriedBy;
    return this.#foreign.shown.find(({ objects }) => objects.has(id))?.offset ?? NOWHERE;
  }

  #shownRect(id: Id): Rect | null {
    const rect = this.bounds(id);
    return rect === null ? null : moved(rect, this.#offsetOf(id));
  }

  get selectionBounds(): Rect | null {
    const { carriedBy, selected } = this.#interaction;
    const rect = selected.bounds(this.#hand.held, carriedBy, this.#foreign.shown);
    return rect === null ? null : this.#viewport.rectToScreen(rect);
  }

  /** Returns whether pointers are still gliding. */
  #showPeople(elapsed: number, now: number): boolean {
    const { pixels, camera } = this.#viewport;
    const toScreen = (point: Point): Point => shownAt(pixels, point);
    const isUncovered = uncovered(this.#scene, this.#settings.slide);
    const rectOf = (id: Id): Rect | null => {
      const rect = this.#shownRect(id);
      return rect !== null && isUncovered(rect) ? rect : null;
    };
    const { tags, pins, badges, pointers } = this.#decorations ?? {};
    tags?.place(rectOf, toScreen);
    pins?.place(rectOf, toScreen, camera.size, isUncovered);
    badges?.place(rectOf, toScreen, camera.size, camera.view.zoom, (id) => {
      const entry = this.#scene.get(id);
      return entry === undefined ? 0 : insetOn(entry.object);
    });
    const isGliding = pointers?.advance(elapsed, now, toScreen, camera.size) ?? false;
    if (this.#interaction.gesture !== 'laser') this.#trails?.end(null, now);
    this.#trails?.show(now, toScreen);
    // A pointer and a trail disappear after a while, even if nothing else happens.
    clearTimeout(this.#pointerTimer);
    const next = Math.min(pointers?.nextChange ?? Infinity, this.#trails?.nextChange ?? Infinity);
    if (next !== Infinity && next > now) {
      this.#pointerTimer = this.#window.setTimeout(
        () => {
          this.#request();
        },
        next - now + 1,
      );
    }
    return isGliding;
  }

  #report(visible: readonly SceneObject[]): void {
    const { camera } = this.#viewport;
    const { ids, by, focus } = this.#selection;
    const { tool, toolKept, hoverPoint, gesture } = this.#interaction;
    // Others only see objects move that will not be where they are now.
    const { held } = this.#hand;
    const isCarrying = held?.copies === false && this.#previews.offered === null;
    const { x, y } = this.#hand.offset;
    // Of many pushed aside others only see the result, instead of a part of them on the move.
    const isPushingMany = held?.isPushed === true && held.objects.size > limits.presenceObjects;
    const carried = held?.isPushed === true ? (isPushingMany ? [] : [...held.objects]) : ids;
    this.#reports.presence(
      hoverPoint === null ? null : camera.toBoard(hoverPoint),
      isCarrying ? { objects: carried, by: { x: rounded(x), y: rounded(y) } } : null,
      gesture === 'laser',
    );
    this.#reports.state({
      tool,
      toolKept,
      selection: ids,
      selectedBy: by,
      selectionBounds: this.selectionBounds,
      canFormGrid: this.#interaction.canFormGrid,
      focus,
      chosenCaption: this.#interaction.chosenCaption,
      gesture,
      view: camera.view,
      contentDirection:
        visible.length > 0 ? null : directionOfContent(camera.view.center, this.#scene.layers),
      graphics: this.#graphics.status,
    });
  }

  // Object tree

  #scheduleMirror(): void {
    if (this.#mirrorTimer !== 0) return;
    this.#mirrorTimer = this.#window.setTimeout(() => {
      this.#mirrorTimer = 0;
      if (this.#interaction.isActive) this.#scheduleMirror();
      else this.#updateMirror();
    }, MIRROR_DELAY);
  }

  #focusMirror(entry: MirroredObject | null, isSelected: boolean): void {
    const { labels } = this.#settings;
    this.#mirror.focus(entry, isSelected, labels, (rect) => this.#viewport.rectToScreen(rect));
  }

  #updateMirror(): void {
    const { labels, slide } = this.#settings;
    const isUncovered = uncovered(this.#scene, slide);
    const focus = this.#mirrored(this.#selection.focus);
    const isFocusCovered = focus !== null && !isUncovered(focus.rect);
    // The focus would be lost together with its element.
    if (isFocusCovered && this.#root.contains(this.#root.ownerDocument.activeElement)) {
      this.#focusMirror(null, false);
    }
    this.#mirror.update(
      this.#scene
        .within(this.#viewport.camera.visible)
        .filter(
          ({ object, rect }) => isUncovered(rect) && this.#scene.closedStackOf(object) === null,
        )
        .map(toMirrored),
      isFocusCovered ? null : focus,
      new Set(this.#selection.ids),
      labels,
      (rect) => this.#viewport.rectToScreen(rect),
    );
  }

  #mirrored(id: Id | null): MirroredObject | null {
    const entry = id === null ? undefined : this.#scene.get(id);
    return entry === undefined ? null : toMirrored(entry);
  }
}

function toMirrored({ object, rect }: SceneObject): MirroredObject {
  return { id: object.id, object, rect, parent: object.props.parent };
}
