import type { PaperColor } from '@zukumi/model';
import { areas, type AreaColor } from './areas.ts';
import { gap, type Block } from './block.ts';
import type { Layout, Place } from '../layout.ts';

/** From little to much energy. */
type Skies = readonly [storm: string, rain: string, clouds: string, bright: string, sun: string];

const fills: readonly AreaColor[] = ['mist', 'sky', 'white', 'sand', 'mint'];
const picture = { width: 200, height: 150 };

/** Five kinds of weather side by side, each with room for notes below. */
export function weather(skies: Skies): Block {
  const below = areas({
    grid: [skies.join(' ')],
    fills: Object.fromEntries(skies.map((sky, index) => [sky, fills[index] ?? 'white'])),
    notes: [2, 3],
  });
  const head = picture.height + gap;
  return {
    size: { width: below.size.width, height: head + below.size.height },
    draw({ layout, place, frame }) {
      const width = (place.width + gap) / skies.length;
      drawings.forEach((draw, index) => {
        const x = place.x + index * width + (width - gap - picture.width) / 2;
        draw((spot, look) => {
          const { x: left, y: top, ...size } = spot;
          const at = { x: x + left, y: place.y + top, ...size };
          layout.scenery(at, { stroke: 'none', ...look }, frame);
        });
      });
      const rest = { ...place, y: place.y + head, height: place.height - head };
      below.draw({ layout, place: rest, frame });
    },
  };
}

type Look = Parameters<Layout['scenery']>[1];
type Pen = (spot: Place, look: Look) => void;

function cloud(pen: Pen, x: number, y: number, fill: PaperColor): void {
  const look = { variant: 'ellipse', fill } as const;
  pen({ x, y: y + 30, width: 80, height: 50 }, look);
  pen({ x: x + 35, y, width: 80, height: 80 }, look);
  pen({ x: x + 80, y: y + 25, width: 80, height: 55 }, look);
}

function sun(pen: Pen, x: number, y: number, size: number): void {
  pen({ x, y, width: size, height: size }, { variant: 'ellipse', fill: 'straw' });
}

/** In the order of the skies. */
const drawings: readonly ((pen: Pen) => void)[] = [
  (pen) => {
    const flash = { x: 88, y: 76, width: 28, height: 70 };
    pen(flash, { variant: 'parallelogram', fill: 'salmon' });
    cloud(pen, 20, 8, 'lilac');
  },
  (pen) => {
    for (const x of [50, 95, 140]) {
      pen({ x, y: 98, width: 8, height: 44 }, { fill: 'sky', rotation: 15 });
    }
    cloud(pen, 20, 8, 'mist');
  },
  (pen) => {
    cloud(pen, 0, 10, 'mist');
    cloud(pen, 40, 60, 'sand');
  },
  (pen) => {
    sun(pen, 90, 6, 100);
    cloud(pen, 10, 60, 'mist');
  },
  (pen) => {
    sun(pen, 35, 10, 130);
  },
];
