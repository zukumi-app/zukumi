import type { PaperColor } from '@zukumi/model';
import { gap, note, roomFor, type Block, type Spot } from './block.ts';

/** New notes are of the colour that is missing here, and have to stand out on every area. */
export type AreaColor = Exclude<PaperColor, 'straw'>;

interface Areas {
  /** Laid out as in a style sheet: one word for each cell, the same word for one area. */
  readonly grid: readonly string[];
  readonly fills: Readonly<Record<string, AreaColor>>;
  /** Notes next to each other and below each other that fit into a cell. */
  readonly notes?: readonly [across: number, down: number];
  /** What grows to the right and upwards. */
  readonly axes?: { readonly x: string; readonly y: string };
}

interface Area {
  readonly name: string;
  readonly column: number;
  readonly row: number;
  readonly wide: number;
  readonly high: number;
}

/** For the title of an area and its hint. */
const head = 112;
/** For the arrow of an axis with its name. */
const axisRoom = 56;

/** Coloured areas with a title. */
export function areas({ grid, fills, notes: [across, down] = [2, 2], axes }: Areas): Block {
  const cells = grid.map((row) => row.split(' '));
  const columns = cells[0]?.length ?? 0;
  if (cells.some((row) => row.length !== columns)) throw new Error('The rows differ in length');
  const all = [...new Set(cells.flat())].map((name) => areaIn(cells, name));
  const room = axes === undefined ? 0 : axisRoom;

  function draw({ layout, place, frame }: Spot): void {
    const [left, bottom] = [place.x + room, place.y + place.height - room];
    const width = (place.width - room + gap) / columns;
    const height = (place.height - room + gap) / cells.length;
    for (const { name, column, row, wide, high } of all) {
      const fill = fills[name];
      if (fill === undefined) throw new Error(`The area "${name}" has no colour`);
      const corner = { x: left + column * width, y: place.y + row * height };
      const size = { width: wide * width - gap, height: high * height - gap };
      layout.area(name, { ...corner, ...size }, fill, frame);
    }
    if (axes === undefined) return;
    const [x, y] = [left - gap / 2, bottom + gap / 2];
    layout.axis(axes.y, { x, y: bottom }, { x, y: place.y }, frame);
    layout.axis(axes.x, { x: left, y }, { x: place.x + place.width, y }, frame);
  }

  return {
    size: {
      width: columns * (roomFor(across) + gap) - gap + room,
      height: cells.length * (head + down * (note + gap) + gap) - gap + room,
    },
    draw,
  };
}

/** Room without a colour, with a pad to take notes from if wanted. */
export function space(across: number, down: number, pad?: PaperColor): Block {
  return {
    size: { width: roomFor(across), height: roomFor(down) },
    draw({ layout, place: { x, y }, frame }) {
      if (pad !== undefined) layout.pad({ x, y }, pad, frame);
    },
  };
}

/** Fails if an area is not a rectangle, because it would lie on others. */
function areaIn(cells: readonly (readonly string[])[], name: string): Area {
  const found = cells.flatMap((row, y) =>
    row.flatMap((cell, x) => (cell === name ? [{ x, y }] : [])),
  );
  const [across, down] = [found.map(({ x }) => x), found.map(({ y }) => y)];
  const [column, row] = [Math.min(...across), Math.min(...down)];
  const [wide, high] = [Math.max(...across) - column + 1, Math.max(...down) - row + 1];
  if (wide * high !== found.length) throw new Error(`The area "${name}" is not a rectangle`);
  return { name, column, row, wide, high };
}
