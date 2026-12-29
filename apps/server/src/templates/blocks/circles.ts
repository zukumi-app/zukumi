import type { AreaColor } from './areas.ts';
import { gap, roomFor, type Block } from './block.ts';

interface Circles {
  readonly left: string;
  readonly both: string;
  readonly right: string;
  readonly fills: readonly [left: AreaColor, right: AreaColor];
}

const diameter = 960;
/** As a share of the diameter. */
const overlap = 0.36;
const title = { fontSize: 36, height: 48 };

/** Two circles that share a part, each with its title above. */
export function circles({ left, both, right, fills }: Circles): Block {
  const head = title.height + gap;
  return {
    size: { width: diameter * (2 - overlap), height: head + diameter },
    draw({ layout, place, frame }) {
      const shared = diameter * overlap;
      const x = place.x + (place.width - 2 * diameter + shared) / 2;
      const y = place.y + head;
      const circle = { y, width: diameter, height: diameter };
      const look = { variant: 'ellipse', stroke: 'grey' } as const;
      layout.scenery({ ...circle, x }, { ...look, fill: fills[0] }, frame);
      const second = x + diameter - shared;
      layout.scenery({ ...circle, x: second }, { ...look, fill: fills[1], opacity: 0.6 }, frame);
      const words = { fontSize: title.fontSize, isBold: true };
      const width = roomFor(2);
      layout.words(left, { x, y: place.y, width }, words, frame);
      layout.words(
        right,
        { x: x + 2 * diameter - shared - width, y: place.y, width },
        words,
        frame,
      );
      const middle = { x: second + gap, y: y + diameter * 0.2, width: shared - 2 * gap };
      // Text of its own would have the colour for the board, which cannot be read here in the dark.
      layout.area(both, { ...middle, height: 56 }, 'white', frame);
    },
  };
}
