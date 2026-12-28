import { tokens } from '@zukumi/design';
import {
  movedBy,
  withPlace,
  type BoardObject,
  type DocumentView,
  type Id,
  type Rect,
} from '@zukumi/model';
import {
  arrangeInGrid,
  gridShapes,
  shapeLike,
  shapeOfWidth,
  shapesWithin,
  type GridShape,
} from '../arrange/grid.ts';
import { boundsOf, type Unit } from '../arrange/units.ts';
import type { GridParts } from './arranging.ts';
import type { Change } from './previews.ts';

const { gap } = tokens.boardObjects.series;

/** The selection as a grid, while a person chooses how many columns it has. */
export class GridChoice {
  readonly #units: readonly Unit[];
  readonly #frame: Rect | null;
  readonly #width: number;
  /** All that can be chosen, from narrow to wide. */
  readonly #shapes: readonly GridShape[];
  #chosen: GridShape;

  constructor({ units, frame }: GridParts) {
    this.#units = units;
    this.#frame = frame;
    const shapes = gridShapes(units, gap);
    this.#shapes = frame === null ? shapes : shapesWithin(shapes, frame);
    const bounds = boundsOf(units);
    this.#width = bounds.width;
    this.#chosen = shapeLike(this.#shapes, bounds);
  }

  get columns(): number {
    return this.#chosen.columns;
  }

  /** The next possible number of columns in this direction. */
  step(by: 1 | -1): void {
    this.#chosen = this.#shapes[this.#shapes.indexOf(this.#chosen) + by] ?? this.#chosen;
  }

  /** The number of columns for a grid this much wider than the selection was. Board units. */
  widen(by: number): void {
    this.#chosen = shapeOfWidth(this.#shapes, this.#width + by);
  }

  /** Whether everything is still there. */
  isIn(document: DocumentView): boolean {
    return this.#units.every(({ ids }) => ids.every((id) => document.get(id) !== undefined));
  }

  /** What has another place in the grid. */
  changes(document: DocumentView): Map<Id, Change> {
    const moves = arrangeInGrid(this.#units, { columns: this.columns, gap }, this.#frame);
    return new Map(
      moves.flatMap(({ ids, by }) =>
        ids.flatMap((id) => {
          const object = document.get(id);
          if (object === undefined) return [];
          const place = movedBy(object, by);
          return [[id, (before: BoardObject) => withPlace(before, place)] as const];
        }),
      ),
    );
  }
}
