import {
  emptyTextField,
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
import type {
  ArrangePlan,
  Badge,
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
import { intersects, type Size } from '../geometry.ts';
import { loadLaterParts } from '../later/index.ts';
import type { TableGrid } from '../kinds/table.ts';
import { createPalette } from '../render/palette.ts';
import { reachBelow } from './badge-place.ts';
import type { Surroundings } from './acting.ts';
import { loadMinimap } from '../minimap/load.ts';
import type { Overview } from './overview.ts';
import { Reports } from './reports.ts';
import { Writing } from './writing.ts';
import { BoardCamera } from './board-camera.ts';
import { BoardMarks } from './board-marks.ts';
import { BoardMirror } from './board-mirror.ts';
import { BoardParts } from './board-parts.ts';
import { BoardPicture } from './board-picture.ts';
import { BoardPlaces } from './board-places.ts';
import { BoardSigns } from './board-signs.ts';
import { BoardTexts } from './board-texts.ts';

/** Taking in the change of so many objects has already held up the next picture. */
const MANY_OBJECTS = 1000;

/** Connects document, input and picture. Everything with rules of its own has its own module. */
export class Board implements Engine, Surroundings {
  readonly camera: BoardCamera;
  readonly #parts: BoardParts;
  readonly #texts: BoardTexts;
  readonly #signs: BoardSigns;
  readonly #marks: BoardMarks;
  readonly #mirror: BoardMirror;
  readonly #picture: BoardPicture;
  readonly #places: BoardPlaces;

  constructor(options: EngineOptions) {
    const parts = new BoardParts(options, {
      surroundings: this,
      draw: (time) => {
        this.#picture.next(time);
      },
      showMissing: () => {
        void this.#showMissing();
      },
    });
    this.#parts = parts;
    this.#texts = new BoardTexts(parts);
    this.#signs = new BoardSigns(parts, options.onIntent);
    this.#marks = new BoardMarks(parts);
    this.#mirror = new BoardMirror(parts);
    this.#places = new BoardPlaces(parts);
    this.#picture = new BoardPicture(
      parts,
      { texts: this.#texts, signs: this.#signs, marks: this.#marks, mirror: this.#mirror },
      new Reports(options),
    );
    this.camera = new BoardCamera(parts, () => this.writing !== null);

    this.#applySettings();
    this.#texts.setCaptionTools();
    this.#watchSize();
    parts.interaction.listen(options.host, parts.stop.signal);
    void this.#texts.prepare();
  }

  setDocument(view: DocumentView): void {
    // From now on somebody can change something.
    this.#parts.laterWork.prepare();
    this.#parts.document = view;
    this.#parts.scene.load(view);
    this.#forgetMissing();
  }

  invalidate(ids: ReadonlySet<Id>): void {
    const isLarge = ids.size >= MANY_OBJECTS;
    this.#picture.isHeldUp ||= isLarge;
    this.#parts.foreign.settle(ids, this.#parts.document);
    // Saving the change has just taken long enough. Who asks for an object meanwhile still gets the new
    // one. What is gone must not stay selected, not even for a moment.
    if (isLarge && [...ids].every((id) => this.#parts.document.get(id) !== undefined)) {
      if (!this.#parts.scene.isBehind) {
        this.#parts.whenCaughtUp.push(() => {
          this.#forgetMissing();
        });
      }
      this.#parts.scene.refreshLater(ids);
      this.#parts.request();
      return;
    }
    this.#parts.scene.refresh(ids);
    this.#forgetMissing();
  }

  /** For an object of a kind nobody has announced, for example from somebody else. */
  async #showMissing(): Promise<void> {
    try {
      await this.#parts.load(loadLaterParts);
    } catch (error) {
      reportError(error);
      return;
    }
    if (!this.#parts.stop.signal.aborted) this.invalidate(this.#parts.scene.takeMissing());
  }

  setDraft(object: BoardObject | null): void {
    const { draft, scene } = this.#parts;
    if (draft !== null && draft.id !== object?.id) scene.override(draft.id, null);
    this.#parts.draft = object;
    this.#showDraft();
    this.#forgetMissing();
  }

  setPreview(objects: readonly BoardObject[]): void {
    this.#parts.previews.announce(objects);
    this.#showDraft();
    this.#parts.request();
  }

  /** Hidden while a preview lies over it. */
  #showDraft(): void {
    const draft = this.#parts.draft;
    if (draft === null) return;
    const rect = outerRect(draft, (id) => this.#parts.document.get(id));
    const { places } = this.#parts.previews.announced;
    const isCovered = [...places.values()].some((place) => intersects(place, rect));
    this.#parts.scene.override(draft.id, isCovered ? null : draft);
  }

  setObstacles(rects: readonly Rect[]): void {
    this.#parts.viewport.setObstacles(rects);
  }

  setTool(tool: Tool, keep: boolean): void {
    if (tool === 'laser') this.#signs.prepareTrails();
    this.#parts.interaction.setTool(tool, keep);
    this.#parts.request();
  }

  select(ids: readonly Id[]): void {
    this.#parts.interaction.select(ids);
    this.#parts.request();
  }

  run(command: Command): boolean {
    this.#parts.request();
    return this.#parts.interaction.run(command);
  }

  beginPlacing(template: ObjectTemplate, event: PointerEvent): void {
    this.#parts.interaction.beginPlacing(template, event.pointerId);
    this.#parts.request();
  }

  makeRoom(axis: 'x' | 'y'): RoomSession | null {
    const { interaction, laterWork } = this.#parts;
    return laterWork.ready === null ? null : interaction.makeRoom(axis);
  }

  afterLoading(act: () => void): void {
    const { laterWork, stop } = this.#parts;
    laterWork.use(() => {
      if (!stop.signal.aborted) act();
    });
  }

  formGrid(): GridSession | null {
    return this.#parts.interaction.formGrid();
  }

  startConnecting(from: Id): void {
    this.#parts.interaction.startConnecting(from);
    this.#parts.request();
  }

  sizeOf(object: BoardObject): { readonly width: number; readonly height: number } {
    return this.#parts.scene.sizeOf(object);
  }

  // What acting on the board needs

  get settings(): EngineSettings {
    return this.#parts.settings;
  }

  get document(): DocumentView {
    return this.#parts.document;
  }

  reveal(object: Id): void {
    this.camera.reveal(object);
  }

  showFocus(): void {
    this.focus();
  }

  changed(): void {
    this.#parts.request();
  }

  // Settings and surroundings

  #forgetMissing(): void {
    this.#parts.selection.forgetMissing();
    this.#parts.interaction.forgetMissing();
    this.#parts.request();
  }

  // Camera

  // Picture

  // Object tree

  update(settings: Partial<EngineSettings>): void {
    const before = this.#parts.settings;
    const now = { ...before, ...settings };
    this.#parts.settings = now;
    this.#applySettings();
    const captionSettings = ['boardLanguage', 'labels', 'authors', 'figures'] as const;
    if (captionSettings.some((name) => now[name] !== before[name])) this.#texts.setCaptionTools();
    if (now.pointers !== before.pointers) this.#signs.updatePointers();
    if ((now.laser ?? null) === null) this.#stopPointing();
    if (now.boardLanguage !== before.boardLanguage || now.hyphenate !== before.hyphenate) {
      this.#texts.setTextTools();
    }
    this.changed();
  }

  setPeople(people: readonly PresentPerson[]): void {
    this.#parts.people = people;
    this.#signs.setPeople(people, performance.now());
    this.changed();
  }

  setPins(pins: readonly Pin[]): void {
    this.#signs.setPins(pins);
    this.changed();
  }

  setBadges(badges: readonly Badge[]): void {
    this.#signs.setBadges(badges);
    this.changed();
  }

  highlight(hits: readonly SearchHit[], current: number): void {
    this.#marks.highlight(hits, current);
    this.changed();
  }

  markTarget(object: Id | null): void {
    this.#marks.target = object;
    this.changed();
  }

  readingOrder(): readonly Id[] {
    return this.#places.readingOrder();
  }

  nextNotePlace(from: Id, direction: 'right' | 'below'): Point {
    return this.#places.nextNotePlace(from, direction);
  }

  freePlace(size: Size, kind?: ObjectKind): Point {
    return this.#places.freePlace(size, kind);
  }

  freePlaceForFrames(size: Size): Point {
    return this.#places.freePlaceForFrames(size);
  }

  dropTargetAt(at: Point, kinds: readonly ObjectKind[]): { object: Id | null; at: Point } {
    return this.#places.dropTargetAt(at, kinds);
  }

  gridPlaces(size: Size, count: number, kind?: ObjectKind): Point[] {
    return this.#places.gridPlaces(size, count, kind);
  }

  arrangeAsGrid(ids: readonly Id[], options: GridOptions): ArrangePlan {
    return this.#places.arrangeAsGrid(ids, options);
  }

  tableGrid(id: Id): TableGrid | null {
    return this.#places.tableGrid(id);
  }

  cardsTop(kanban: Id): number | null {
    return this.#places.cardsTop(kanban);
  }

  middleOf(connector: Id): Rect | null {
    return this.#places.middleOf(connector);
  }

  isFreeBeside(object: Id, at: Point, reach: number): boolean {
    return this.#places.isFreeBeside(object, at, reach);
  }

  bounds(id: Id): Rect | null {
    return this.#parts.scene.get(id)?.rect ?? null;
  }

  badgeReach(id: Id): number {
    const entry = this.#parts.scene.get(id);
    return entry === undefined ? 0 : reachBelow(entry.object);
  }

  attachMinimap(canvas: HTMLCanvasElement): () => void {
    const { scene, viewport } = this.#parts;
    let overview: Overview | null = null;
    let isStopped = false;
    void loadMinimap().then(({ Overview, surfaceOf }) => {
      if (isStopped) return;
      overview = new Overview(
        surfaceOf(canvas),
        { scene, viewport },
        this.#parts,
        this.camera.look,
      );
      this.#picture.overview?.destroy();
      this.#picture.overview = overview;
    });
    return () => {
      isStopped = true;
      overview?.destroy();
      if (this.#picture.overview === overview) this.#picture.overview = null;
    };
  }

  beginWriting(object: Id, field: string, { waits } = { waits: false }): WritingSession {
    const parts = this.#parts;
    this.#picture.writing?.end();
    const text = parts.scene.get(object)?.object.texts[field] ?? emptyTextField(object);
    const writing = new Writing(
      { object, field, content: text.content },
      parts.scene,
      () => ({
        view: parts.viewport.pixels,
        palette: parts.palette,
        language: parts.settings.boardLanguage,
        offsetOf: (id) => parts.offsetOf(id),
      }),
      {
        onStart: parts.request,
        onEnd: () => {
          if (this.#picture.writing !== writing) return;
          this.#picture.writing = null;
          parts.scene.setWriting(null);
          parts.request();
        },
        isWaiting: waits,
      },
    );
    this.#picture.writing = writing;
    parts.request();
    return writing;
  }

  focus(): void {
    this.#mirror.focus();
  }

  destroy(): void {
    this.#parts.stop.abort();
    this.#picture.destroy();
    this.#signs.destroy();
    this.#mirror.destroy();
    this.#parts.graphics.destroy();
    this.#parts.root.remove();
    this.#parts.probe.remove();
  }

  get writing(): Id | null {
    return this.#picture.written;
  }

  get draft(): Id | null {
    return this.#parts.draft?.id ?? null;
  }

  get selectionBounds(): Rect | null {
    return this.#parts.selectionBounds;
  }

  point(places: readonly Point[]): void {
    this.#signs.point(places);
  }

  settled(): void {
    const { scene, viewport } = this.#parts;
    // The next picture reports as well.
    if (!scene.isBehind) this.#picture.report(scene.within(viewport.camera.visible));
  }

  #stopPointing(): void {
    const { interaction } = this.#parts;
    if (interaction.tool === 'laser') interaction.setTool('select', false);
    this.#signs.stopPointing();
  }

  #applySettings(): void {
    const { settings, root, scene, foreign, interaction, graphics } = this.#parts;
    const { theme, reducedMotion, labels, boardLanguage, readOnly, mayProtect } = settings;
    if (this.#parts.palette.theme !== theme) {
      this.#parts.palette = createPalette(theme);
      this.#signs.setPalette();
    }
    graphics.preferWebGpu(settings.prefersWebGpu ?? false);
    foreign.reducedMotion = reducedMotion;
    this.#signs.setReducedMotion(reducedMotion);
    root.setAttribute('aria-label', labels.canvas);
    // Names of objects quote what people have written, so they are in the language of the board.
    root.lang = boardLanguage;
    scene.setMayProtect(mayProtect ?? false);
    if (readOnly) interaction.abort();
  }

  #watchSize(): void {
    const { viewport, window, host, stop } = this.#parts;
    const { signal } = stop;
    const observer = new ResizeObserver(() => {
      this.#fitToHost();
    });
    observer.observe(host);
    signal.addEventListener('abort', () => {
      observer.disconnect();
    });

    const watchPixelRatio = (): void => {
      viewport.pixelRatio = window.devicePixelRatio;
      const query = `(resolution: ${String(viewport.pixelRatio)}dppx)`;
      window.matchMedia(query).addEventListener(
        'change',
        () => {
          watchPixelRatio();
          this.#fitToHost();
          this.#texts.setTextTools();
        },
        { once: true, signal },
      );
    };
    watchPixelRatio();
    this.#fitToHost();
  }

  #fitToHost(): void {
    const { viewport, host, graphics } = this.#parts;
    viewport.resize(host.clientWidth, host.clientHeight);
    const { width, height } = viewport.pixels;
    // A resized canvas is empty until it is drawn again, so that must not wait for the next frame.
    if (graphics.resize(width, height)) this.#picture.draw(performance.now());
  }
}
