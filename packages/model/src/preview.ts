import { standaloneCopies } from './copies.ts';
import { objectRect } from './geometry/object-geometry.ts';
import { layerOrder } from './layers.ts';
import { type BoardObject, type BoardState } from './objects.ts';

/** Half of a common screen at 100 %. The preview shows two by two of these cells. */
const cell = { width: 800, height: 500 } as const;

interface Cell {
  readonly column: number;
  readonly row: number;
  readonly objects: BoardObject[];
}

/**
 * Objects of the densest area for the board card, from bottom to top. They carry neither author nor
 * editing state, only what is needed to draw them.
 */
export function previewObjects(state: BoardState, limit: number): BoardObject[] {
  const get = state.objects.get.bind(state.objects);
  const cells = new Map<string, Cell>();
  for (const object of state.objects.values()) {
    const { x, y, width, height } = objectRect(object, get);
    const column = Math.floor((x + width / 2) / cell.width);
    const row = Math.floor((y + height / 2) / cell.height);
    const key = cellKey(column, row);
    const found = cells.get(key) ?? { column, row, objects: [] };
    found.objects.push(object);
    cells.set(key, found);
  }

  let densest: BoardObject[] = [];
  for (const { column, row } of cells.values()) {
    for (const area of areasAround(cells, column, row)) {
      if (area.length > densest.length) densest = area;
    }
  }
  return standaloneCopies(layerOrder(densest).slice(-limit), get);
}

/** All areas of two by two cells that contain the given cell. */
function areasAround(
  cells: ReadonlyMap<string, Cell>,
  column: number,
  row: number,
): BoardObject[][] {
  const steps = [0, 1];
  return steps.flatMap((left) =>
    steps.map((up) =>
      steps.flatMap((right) =>
        steps.flatMap(
          (down) => cells.get(cellKey(column - left + right, row - up + down))?.objects ?? [],
        ),
      ),
    ),
  );
}

function cellKey(column: number, row: number): string {
  return `${String(column)}/${String(row)}`;
}
