import {
  withContent,
  type DocumentView,
  type Id,
  type ObjectKind,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { EngineSettings, ObjectTemplate } from '../contract.ts';
import { centerOf, moved, union } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { type DraggedEdges, snap, type Snap, snapEdges, snapPixels } from '../snapping/snap.ts';
import type { Resized, Snapping } from '../tools/tool.ts';
import { placeAround, startSizeOf } from './commands.ts';
import type { Hand } from './hand.ts';
import type { Previews } from './previews.ts';
import type { Viewport } from './viewport.ts';

/** On a crowded board only the closest objects count, otherwise everything would snap. */
const MOST_NEIGHBOURS = 200;
const NOTHING: Snap = { by: { x: 0, y: 0 }, guides: [] };

interface Things {
  /** What a change of the objects, or a new one of the kind, may depend on. */
  sceneFor: (objects: readonly Id[], kind?: ObjectKind) => SceneView;
  readonly viewport: Viewport;
  readonly hand: Hand;
  readonly previews: Previews;
}

/** Read anew every time, because both change while the board is open. */
interface BoardAround {
  readonly document: DocumentView;
  readonly settings: Pick<EngineSettings, 'snapping' | 'grid'>;
}

/** Lines up what a person moves, creates or resizes with the objects to be seen around it. */
export class Neighbourhood implements Snapping {
  readonly #things: Things;
  readonly #board: BoardAround;

  constructor(things: Things, board: BoardAround) {
    this.#things = things;
    this.#board = board;
  }

  move(objects: readonly Id[], by: Point, copies: boolean): Snap {
    const { hand } = this.#things;
    const scene = this.#things.sceneFor(objects);
    const entries = objects.flatMap((id) => scene.get(id) ?? []);
    const rect = union(entries.filter(canSnap).map((entry) => entry.rect));
    if (rect === null) return NOTHING;
    // Copies also line up with what they are copied from.
    const moving = copies
      ? new Set<Id>()
      : (hand.held?.objects ?? withContent(objects, this.#board.document));
    const target = moved(rect, by);
    return this.#onGrid(target, snap(target, this.#around(target, moving, scene), this.#reach));
  }

  place(template: ObjectTemplate, middle: Point): Snap {
    const size = startSizeOf(template);
    const rect = { ...placeAround(template, middle), ...size };
    const neighbours = this.#around(rect, new Set(), this.#things.sceneFor([], template.kind));
    return this.#onGrid(rect, snap(rect, neighbours, this.#reach));
  }

  corner({ x, y }: Point): Point {
    return { x: this.#lineNear(x), y: this.#lineNear(y) };
  }

  /** Heights of the other notes to be seen. */
  heightsAround(note: SceneObject): number[] {
    const { viewport } = this.#things;
    if (this.#board.settings.snapping === 'off') return [];
    const heights = this.#things
      .sceneFor([note.object.id])
      .within(viewport.camera.visible)
      .filter(({ object }) => object.kind === 'note' && object.id !== note.object.id)
      .map(({ box }) => box.height);
    return [...new Set(heights)];
  }

  resize(rect: Rect, dragged: DraggedEdges, { objects, keepsRatio }: Resized): Snap {
    const neighbours = this.#around(rect, new Set(objects), this.#things.sceneFor(objects));
    const found = snapEdges(rect, dragged, neighbours, { reach: this.#reach, keepsRatio });
    // With fixed proportions hardly ever both sides would fit on lines.
    if (keepsRatio) return found;
    const edges = {
      x: dragged.x === 1 ? rect.x + rect.width : rect.x,
      y: dragged.y === 1 ? rect.y + rect.height : rect.y,
    };
    const { by, guides } = this.#onGrid(edges, found);
    return { by: { x: dragged.x === 0 ? 0 : by.x, y: dragged.y === 0 ? 0 : by.y }, guides };
  }

  get #reach(): number {
    const { snapping = 'soft' } = this.#board.settings;
    const pixels = snapping === 'strong' ? snapPixels.strong : snapPixels.soft;
    return pixels / this.#things.viewport.camera.view.zoom;
  }

  /** Neighbours go first, and the grid counts on every axis where none of them is close. */
  #onGrid(at: Point, { by, guides }: Snap): Snap {
    const isFree = (axis: 'x' | 'y'): boolean => !guides.some((guide) => guide.axis === axis);
    return {
      by: {
        x: isFree('x') ? this.#lineNear(at.x) - at.x : by.x,
        y: isFree('y') ? this.#lineNear(at.y) - at.y : by.y,
      },
      guides,
    };
  }

  /** The same place if there is no grid. */
  #lineNear(place: number): number {
    const { grid = null } = this.#board.settings;
    return grid === null ? place : Math.round(place / grid.size) * grid.size;
  }

  #around(rect: Rect, except: ReadonlySet<Id>, scene: SceneView): Rect[] {
    if (this.#board.settings.snapping === 'off') return [];
    const { viewport, previews } = this.#things;
    const isNeighbour = (entry: SceneObject): boolean =>
      canSnap(entry) && !except.has(entry.object.id) && entry.object.id !== previews.offered;
    const rects = scene
      .within(viewport.camera.visible)
      .filter(isNeighbour)
      .map((entry) => entry.rect);
    if (rects.length <= MOST_NEIGHBOURS) return rects;
    const middle = centerOf(rect);
    const distanceTo = (other: Rect): number => {
      const { x, y } = centerOf(other);
      return Math.hypot(x - middle.x, y - middle.y);
    };
    return rects.sort((a, b) => distanceTo(a) - distanceTo(b)).slice(0, MOST_NEIGHBOURS);
  }
}

/** Connectors have no edges of their own. */
function canSnap({ object }: SceneObject): boolean {
  return object.kind !== 'connector';
}
