import type { Id, Point, PresentPerson, Rect } from '@zukumi/model';
import type { Badge, EngineOptions, Pin } from '../contract.ts';
import { insetOn } from './badge-place.ts';
import { signOn } from './sign.ts';
import type { Decorations } from './decorations.ts';
import { loadTrails } from './load-trails.ts';
import type { Trails } from './trails.ts';
import { uncovered } from './uncovered.ts';
import { shownAt } from './viewport.ts';
import type { BoardParts } from './board-parts.ts';

/** Everything over the board that belongs to people and objects: names, pointers, pins and badges. */
export class BoardSigns {
  readonly #board: BoardParts;
  readonly #onIntent: EngineOptions['onIntent'];
  #decorations: Decorations | null = null;
  #areDecorationsRequested = false;
  /** Null until somebody points with the laser. */
  #trails: Trails | null = null;
  #areTrailsRequested = false;
  #shownPins: readonly Pin[] = [];
  #shownBadges: readonly Badge[] = [];
  #pointerTimer = 0;

  constructor(board: BoardParts, onIntent: EngineOptions['onIntent']) {
    this.#board = board;
    this.#onIntent = onIntent;
  }

  setPeople(people: readonly PresentPerson[], now: number): void {
    if (people.length > 0) void this.#prepareDecorations();
    if (people.some(({ presence }) => presence.laser === true)) this.prepareTrails();
    this.#board.foreign.update(people, this.#board.document, now);
    this.updatePointers();
    this.#decorations?.tags.update(people, this.#board.palette);
  }

  setPins(pins: readonly Pin[]): void {
    this.#shownPins = pins;
    if (pins.length > 0) void this.#prepareDecorations();
    this.#decorations?.pins.update(pins, this.#board.palette.theme);
  }

  setBadges(badges: readonly Badge[]): void {
    this.#shownBadges = badges;
    if (badges.length > 0) void this.#prepareDecorations();
    this.#decorations?.badges.update(badges, this.#board.palette.theme);
  }

  /** For another theme. */
  setPalette(): void {
    if (this.#trails !== null) this.#trails.palette = this.#board.palette;
    this.#decorate();
  }

  setReducedMotion(reducedMotion: boolean): void {
    if (this.#decorations !== null) this.#decorations.pointers.reducedMotion = reducedMotion;
    if (this.#trails !== null) this.#trails.reducedMotion = reducedMotion;
  }

  point(places: readonly Point[]): void {
    const color = this.#board.settings.laser ?? null;
    if (color === null) return;
    this.#trails?.drawAll(null, color, places, performance.now());
  }

  stopPointing(): void {
    this.#trails?.clear('own');
  }

  destroy(): void {
    clearTimeout(this.#pointerTimer);
    this.#decorations?.pins.destroy();
  }

  async #prepareDecorations(): Promise<void> {
    if (this.#areDecorationsRequested) return;
    this.#areDecorationsRequested = true;
    try {
      const { Decorations: Shown } = await this.#board.load(() => import('./decorations.ts'));
      if (this.#board.stop.signal.aborted) return;
      const isForFingers = this.#board.window.matchMedia('(pointer: coarse)').matches;
      const places = { host: this.#board.host, layer: this.#board.overlay };
      this.#decorations = new Shown(places, isForFingers, (pin) => {
        this.#onIntent({ type: 'pin', pin });
      });
      this.#decorate();
      this.#board.request();
    } catch (error) {
      // The next one asks again.
      this.#areDecorationsRequested = false;
      reportError(error);
    }
  }

  #decorate(): void {
    const { pins, badges, tags, pointers } = this.#decorations ?? {};
    const { theme } = this.#board.palette;
    pins?.update(this.#shownPins, theme);
    badges?.update(this.#shownBadges, theme);
    tags?.update(this.#board.people, this.#board.palette);
    if (pointers !== undefined) {
      pointers.trails = this.#trails;
      pointers.reducedMotion = this.#board.settings.reducedMotion;
    }
    this.updatePointers();
  }

  updatePointers(): void {
    const { pointers = 'moving' } = this.#board.settings;
    const [people, shown] =
      pointers === 'hidden' ? [[], 'moving' as const] : [this.#board.people, pointers];
    this.#decorations?.pointers.update(people, this.#board.palette, performance.now(), shown);
    if (pointers !== 'moving' && pointers !== 'laser') this.#trails?.clear('others');
  }

  prepareTrails(): void {
    if (this.#areTrailsRequested) return;
    this.#areTrailsRequested = true;
    loadTrails().then(
      ({ Trails: Shown }) => {
        this.#trails = new Shown(signOn(this.#board.overlay), this.#board.palette);
        this.#trails.reducedMotion = this.#board.settings.reducedMotion;
        if (this.#decorations !== null) this.#decorations.pointers.trails = this.#trails;
        this.#board.request();
      },
      () => {
        // The next one who points asks again.
        this.#areTrailsRequested = false;
      },
    );
  }

  /** Puts all signs in their places. Returns whether pointers or trails are still moving. */
  show(elapsed: number, now: number): boolean {
    const { viewport, scene, settings, interaction } = this.#board;
    const { pixels, camera } = viewport;
    const toScreen = (point: Point): Point => shownAt(pixels, point);
    this.#place(toScreen, uncovered(scene, settings.slide));
    const isGliding =
      this.#decorations?.pointers.advance(elapsed, now, toScreen, camera.size) ?? false;
    if (interaction.gesture !== 'laser') this.#trails?.end(null, now);
    const isRunningOut = this.#trails?.show(now, toScreen) ?? false;
    this.#waitForNextChange(now);
    return isGliding || isRunningOut;
  }

  #place(toScreen: (point: Point) => Point, isUncovered: (rect: Rect) => boolean): void {
    if (this.#decorations === null) return;
    const { tags, pins, badges } = this.#decorations;
    const { size, view } = this.#board.viewport.camera;
    const rectOf = (id: Id): Rect | null => {
      const rect = this.#board.shownRect(id);
      return rect !== null && isUncovered(rect) ? rect : null;
    };
    tags.place(rectOf, toScreen);
    pins.place(rectOf, toScreen, { size, zoom: view.zoom }, isUncovered);
    badges.place(rectOf, toScreen, { size, zoom: view.zoom }, (id) => {
      const entry = this.#board.scene.get(id);
      return entry === undefined ? 0 : insetOn(entry.object);
    });
  }

  /** A pointer and a trail disappear after a while, even if nothing else happens. */
  #waitForNextChange(now: number): void {
    clearTimeout(this.#pointerTimer);
    const next = Math.min(
      this.#decorations?.pointers.nextChange(now) ?? Infinity,
      this.#trails?.nextChange(now) ?? Infinity,
    );
    if (next === Infinity || next <= now) return;
    this.#pointerTimer = this.#board.window.setTimeout(this.#board.request, next - now + 1);
  }
}
