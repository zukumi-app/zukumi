import {
  planRoom,
  roomDistance,
  roomOperations,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
  type Rect,
  type RoomPlan,
} from '@zukumi/model';
import { roomAxisAt } from '../arrange/room-axis.ts';
import { contains } from '../geometry.ts';
import type { Mark } from '../render/encode.ts';
import type { Scene, SceneObject } from '../scene/scene.ts';
import type { Hand } from './hand.ts';
import { frame, guideMark } from './marks.ts';

type Axis = 'x' | 'y';

const NONE: ReadonlySet<Id> = new Set();
const HELD_GAP = 3;
const LINE = 2;

/** Which way things move apart at a point. What lies around it as a whole is never pushed aside. */
export function axisAt(point: Point, layers: readonly SceneObject[]): Axis {
  const around = layers.filter(
    ({ object: { kind }, rect }) =>
      kind !== 'connector' && !((kind === 'frame' || kind === 'lanes') && contains(rect, point)),
  );
  return roomAxisAt(
    point,
    around.map(({ rect }) => rect),
  );
}

/** From one edge of the view to the other. */
export function lineMark(axis: Axis, line: number, visible: Rect): Mark {
  const [start, length] = axis === 'x' ? [visible.y, visible.height] : [visible.x, visible.width];
  return guideMark(axis, line, start, start + length, LINE);
}

/** Room between objects while somebody makes or closes it. Nothing is saved before the end. */
export class Room {
  readonly #scene: Scene;
  readonly #hand: Hand;
  #plan: RoomPlan | null = null;
  #distance = 0;
  /** Objects shown differently from the document: grown frames, and ends of connectors. */
  #changed: readonly Id[] = [];

  constructor(scene: Scene, hand: Hand) {
    this.#scene = scene;
    this.#hand = hand;
  }

  get plan(): RoomPlan | null {
    return this.#plan;
  }

  get distance(): number {
    return this.#distance;
  }

  open(
    axis: Axis,
    line: number,
    objects: DocumentView,
    isFixed: (object: BoardObject) => boolean,
  ): RoomPlan {
    this.cancel();
    const rectOf = ({ id }: BoardObject): Rect =>
      this.#scene.get(id)?.rect ?? { x: 0, y: 0, width: 0, height: 0 };
    const plan = planRoom({ objects, rectOf, axis, line, isFixed });
    this.#plan = plan;
    this.#hand.lift(plan.moved, true);
    return plan;
  }

  /** Takes the closest distance that is possible. `snap` decides where things may come to lie. */
  widen(wanted: number, objects: DocumentView, snap: (distance: number) => number): void {
    if (this.#plan === null) return;
    // What touches must do so exactly, wherever that is.
    const possible = roomDistance(this.#plan, wanted);
    const distance = possible === wanted ? roomDistance(this.#plan, snap(wanted)) : possible;
    if (distance === this.#distance) return;
    this.#distance = distance;
    const { axis } = this.#plan;
    this.#hand.carry({ x: axis === 'x' ? distance : 0, y: axis === 'y' ? distance : 0 });
    this.#showChanged(this.#plan, objects);
  }

  /** Ends it. Returns what is to be saved. */
  finish(objects: DocumentView): Operation[] {
    const operations =
      this.#plan === null ? [] : roomOperations(this.#plan, this.#distance, objects);
    this.cancel();
    return operations;
  }

  cancel(): void {
    if (this.#plan === null) return;
    this.#plan = null;
    this.#distance = 0;
    this.#hand.release();
    this.#restore();
  }

  /** The line, the room beside it, and what stays although it lies beyond. */
  marks(visible: Rect): Mark[] {
    if (this.#plan === null) return [];
    const { axis, line, held } = this.#plan;
    const [from, to] = [
      Math.min(line, line + this.#distance),
      Math.max(line, line + this.#distance),
    ];
    const rect: Rect =
      axis === 'x'
        ? { x: from, y: visible.y, width: to - from, height: visible.height }
        : { x: visible.x, y: from, width: visible.width, height: to - from };
    return [
      from === to ? lineMark(axis, line, visible) : { type: 'area', rect },
      ...[...held]
        .flatMap((id) => this.#scene.get(id) ?? [])
        .map((entry: SceneObject) => frame(entry, 'line-amber', HELD_GAP)),
    ];
  }

  #showChanged(plan: RoomPlan, objects: DocumentView): void {
    // Everything else is in the hand, which only shifts what has been drawn before.
    const operations = roomOperations({ ...plan, moved: NONE }, this.#distance, objects);
    if (operations.length === 0) {
      this.#restore();
      return;
    }
    const shown = operations.flatMap((operation): BoardObject[] => {
      const object = objects.get(operation.object);
      if (object === undefined || operation.op !== 'set') return [];
      // The changes were made for this very object, which the compiler cannot follow.
      return [{ ...object, props: { ...object.props, ...operation.props } } as BoardObject];
    });
    this.#scene.overrideAll(shown);
    this.#changed = shown.map(({ id }) => id);
  }

  #restore(): void {
    for (const id of this.#changed) this.#scene.override(id, null);
    this.#changed = [];
  }
}
