import type { Id, ObjectKind, Point, Rect } from '@zukumi/model';
import type { GridOptions } from '../arrange/grid.ts';
import { blockPlaces } from '../arrange/places.ts';
import { toBoard } from '../camera/view.ts';
import type { ArrangePlan, Engine, EngineSettings } from '../contract.ts';
import { holdsAnything } from '../kinds/holding.ts';
import { later } from '../later/index.ts';
import type { TableGrid } from '../kinds/table.ts';
import { isFreeBeside } from '../scene/free-beside.ts';
import { framePlaces, freePlaceNear, nextInSeries, takenPlaces } from '../scene/placement.ts';
import { inReadingOrder } from '../scene/reading-order.ts';
import { uncovered } from './uncovered.ts';
import { toMirrored } from './board-mirror.ts';
import type { BoardParts } from './board-parts.ts';

/** Answers where something lies on the board, and where there is room. */
export class BoardPlaces {
  readonly #board: BoardParts;
  /** The last reading order somebody asked for. */
  #order: {
    readonly revision: number;
    readonly slide: EngineSettings['slide'];
    readonly ids: readonly Id[];
  } | null = null;

  constructor(board: BoardParts) {
    this.#board = board;
  }

  nextNotePlace(from: Id, direction: 'right' | 'below'): Point {
    const rect = this.#board.scene.get(from)?.rect;
    if (rect === undefined) throw new Error('There is no such note.');
    const holder = this.#board.scene.get(this.#board.scene.get(from)?.object.props.parent ?? '');
    const frame = holder !== undefined && holdsAnything(holder.object) ? holder.rect : null;
    return nextInSeries(rect, direction, takenPlaces(this.#board.sceneFor('note').layers), frame);
  }

  freePlace(size: { width: number; height: number }, kind?: ObjectKind): Point {
    return freePlaceNear(this.#middleOfView, size, this.#takenByContent(kind));
  }

  freePlaceForFrames(size: { width: number; height: number }): Point {
    const { layers } = this.#board.sceneFor('frame');
    const taken = [...this.#takenByContent('frame'), ...framePlaces(layers)];
    return freePlaceNear(this.#middleOfView, size, taken);
  }

  /** The middle of what nothing covers, on the board. */
  get #middleOfView(): Point {
    const { camera } = this.#board.viewport;
    const { left, right, top, bottom } = camera.covered;
    // On the way elsewhere, a new object belongs to where the way leads.
    return toBoard(camera.goal, camera.size, {
      x: (left + camera.size.width - right) / 2,
      y: (top + camera.size.height - bottom) / 2,
    });
  }

  dropTargetAt(at: Point, kinds: readonly ObjectKind[]): { object: Id | null; at: Point } {
    const point = this.#board.viewport.camera.toBoard(at);
    const found = this.#board.openScene.objectAround(point, ({ kind }) => kinds.includes(kind));
    return { object: found?.object.id ?? null, at: point };
  }

  gridPlaces(size: { width: number; height: number }, count: number, kind?: ObjectKind): Point[] {
    return blockPlaces(this.#middleOfView, size, count, this.#takenByContent(kind));
  }

  arrangeAsGrid(ids: readonly Id[], options: GridOptions): ArrangePlan {
    return later().gridPlan(new Set(ids), options, this.#board.openScene);
  }

  tableGrid(id: Id): TableGrid | null {
    const entry = this.#board.scene.get(id);
    return entry?.object.kind === 'table'
      ? later().gridOf(entry.object, this.#board.scene.surroundingsOf(entry))
      : null;
  }

  cardsTop(kanban: Id): number | null {
    const entry = this.#board.scene.get(kanban);
    if (entry?.object.kind !== 'kanban') return null;
    return later().kanbanLayoutOf(entry.object, this.#board.scene.surroundingsOf(entry)).cards;
  }

  lineAreas(connector: Id): ReturnType<Engine['lineAreas']> {
    const { scene } = this.#board;
    const entry = scene.get(connector);
    if (entry?.object.kind !== 'connector') return null;
    return { middle: scene.middleOf(entry), outline: scene.outlineOf(entry) };
  }

  isFreeBeside(object: Id, at: Point, reach: number): boolean {
    const { scene, viewport } = this.#board;
    const { camera } = viewport;
    const entry = scene.get(object);
    if (entry === undefined) return true;
    return isFreeBeside(scene, entry, camera.toBoard(at), reach / camera.view.zoom);
  }

  readingOrder(): readonly Id[] {
    const { layers, revision } = this.#board.scene;
    const { slide } = this.#board.settings;
    // A search asks again with every character.
    if (this.#order?.revision !== revision || this.#order.slide !== slide) {
      const isUncovered = uncovered(this.#board.scene, slide);
      const ids = inReadingOrder(layers.map(toMirrored))
        .filter(({ rect }) => isUncovered(rect))
        .map(({ id }) => id);
      this.#order = { revision, slide, ids };
    }
    return this.#order.ids;
  }

  /** An object nobody has written in yet gives way to what a person puts on the board. */
  #takenByContent(kind: ObjectKind | undefined): Rect[] {
    return takenPlaces(this.#board.sceneFor(kind).layers, this.#board.draft?.id);
  }
}
