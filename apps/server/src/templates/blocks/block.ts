import type { Id } from '@zukumi/model';
import type { Layout, Place, Size } from '../layout.ts';

/** Where a block has found its place. */
export interface Spot {
  readonly layout: Layout;
  readonly place: Place;
  readonly frame: Id;
}

/** A part of a frame that several templates use. */
export interface Block {
  /** The least it needs. It may get more. */
  readonly size: Size;
  readonly draw: (spot: Spot) => void;
}

/** Side of a note, and the room around everything. */
export const note = 200;
export const gap = 24;

/** Side of a field with this many notes in a row. */
export function roomFor(notes: number): number {
  return notes * (note + gap) + gap;
}

/** Blocks next to each other, equally high. The last one takes the room that is left. */
export function beside(...blocks: readonly Block[]): Block {
  const between = 2 * gap;
  return {
    size: {
      width: blocks.reduce((sum, { size }) => sum + size.width, (blocks.length - 1) * between),
      height: Math.max(...blocks.map(({ size }) => size.height)),
    },
    draw({ place, ...spot }) {
      let { x } = place;
      blocks.forEach(({ size, draw }, index) => {
        const isLast = index === blocks.length - 1;
        const width = isLast ? place.x + place.width - x : size.width;
        draw({ ...spot, place: { ...place, x, width } });
        x += width + between;
      });
    },
  };
}

/** Blocks below each other. The last one takes the room that is left. */
export function stacked(...blocks: readonly Block[]): Block {
  return {
    size: {
      width: Math.max(...blocks.map(({ size }) => size.width)),
      height: blocks.reduce((sum, { size }) => sum + size.height, (blocks.length - 1) * gap),
    },
    draw({ place, ...spot }) {
      let { y } = place;
      blocks.forEach(({ size, draw }, index) => {
        const isLast = index === blocks.length - 1;
        const height = isLast ? place.y + place.height - y : size.height;
        draw({ ...spot, place: { ...place, y, height } });
        y += height + gap;
      });
    },
  };
}
