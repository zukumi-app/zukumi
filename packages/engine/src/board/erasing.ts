import {
  decodeStroke,
  encodeStroke,
  rectBetween,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import { grow } from '../geometry.ts';
import type { Scene } from '../scene/scene.ts';
import type { StrokePoint } from '../strokes/drawing.ts';
import { eraseFrom, type EraserStep } from '../strokes/erase.ts';
import { cornerOf } from '../tools/draw.ts';

type Stroke = ObjectOf<'stroke'>;

interface Touched {
  readonly stroke: Stroke;
  /** What is left, in the coordinates of the line. */
  readonly pieces: readonly (readonly StrokePoint[])[];
}

/** The widest line there can be, because the scene knows lines only without their width. */
const WIDEST = 100;

/** What an eraser does to the lines of a board. Nothing changes before the end. */
export class Erasing {
  readonly #scene: Scene;
  readonly #touched = new Map<Id, Touched>();
  /** Reading the bytes takes a moment, and the eraser comes by many times. */
  readonly #points = new Map<string, readonly StrokePoint[]>();

  constructor(scene: Scene) {
    this.#scene = scene;
  }

  /** The lines it has touched. */
  get touched(): ReadonlyMap<Id, Touched> {
    return this.#touched;
  }

  /** Whole lines disappear at the first touch, otherwise only the part below the eraser. */
  add(step: EraserStep, mode: 'whole' | 'part'): void {
    const area = grow(rectBetween(step.from, step.to), step.radius + WIDEST);
    for (const { object } of this.#scene.within(area)) {
      if (object.kind !== 'stroke' || this.#scene.isFixed(object)) continue;
      const { x, y, width } = object.props;
      const own = {
        ...step,
        from: { x: step.from.x - x, y: step.from.y - y },
        to: { x: step.to.x - x, y: step.to.y - y },
      };
      const before = this.#touched.get(object.id)?.pieces ?? [this.#pointsOf(object)];
      const results = before.map((piece) => eraseFrom(piece, width, own));
      if (results.every((result) => result === null)) continue;
      const pieces =
        mode === 'whole' ? [] : before.flatMap((piece, index) => results[index] ?? [piece]);
      this.#touched.set(object.id, { stroke: object, pieces });
    }
  }

  /** What is left of the lines, as objects that are not on the board yet. */
  remains(): BoardObject[] {
    return [...this.#touched.values()].flatMap(({ stroke, pieces }) =>
      pieces.map((piece, index) => ({
        ...stroke,
        id: `${stroke.id}/${String(index)}`,
        props: propsOf(stroke, piece),
      })),
    );
  }

  /** Puts the pieces in the place of the lines and starts over. */
  finish(newId: () => Id): Operation[] {
    const operations = [...this.#touched].flatMap(([object, { stroke, pieces }]): Operation[] => [
      { op: 'delete', object },
      ...pieces.map((piece): Operation => ({
        op: 'create',
        object: newId(),
        kind: 'stroke',
        props: propsOf(stroke, piece),
      })),
    ]);
    this.cancel();
    return operations;
  }

  cancel(): void {
    this.#touched.clear();
    this.#points.clear();
  }

  #pointsOf({ props }: Stroke): readonly StrokePoint[] {
    const points = this.#points.get(props.points) ?? decodeStroke(props.points);
    this.#points.set(props.points, points);
    return points;
  }
}

function propsOf({ props }: Stroke, points: readonly StrokePoint[]): Stroke['props'] {
  const corner = cornerOf(points);
  return {
    ...props,
    x: props.x + corner.x,
    y: props.y + corner.y,
    points: encodeStroke(points, corner),
  };
}
