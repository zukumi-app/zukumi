import { areas } from './areas.ts';
import { gap, roomFor, type Block } from './block.ts';

/** What drives a boat, what holds it back, where it goes and what lies in its way. */
type Areas = Readonly<Record<'wind' | 'island' | 'anchor' | 'rocks', string>>;

const boatWidth = 520;

/** A boat on the water, with an area on each side above and below the surface. */
export function sailboat({ wind, island, anchor, rocks }: Areas): Block {
  const left = areas({
    grid: [wind, anchor],
    fills: { [wind]: 'mint', [anchor]: 'salmon' },
    notes: [3, 2],
  });
  const right = areas({
    grid: [island, rocks],
    fills: { [island]: 'sand', [rocks]: 'mist' },
    notes: [3, 2],
  });
  return {
    size: { width: 2 * roomFor(3) + boatWidth + 2 * gap, height: left.size.height },
    draw({ place, ...spot }) {
      const width = (place.width - boatWidth - 2 * gap) / 2;
      const middle = { x: place.x + width + gap, y: place.y + place.height / 2 };
      const { layout, frame } = spot;
      const water = { x: middle.x, y: middle.y, width: boatWidth, height: place.height / 2 };
      const calm = { stroke: 'none' } as const;
      left.draw({ ...spot, place: { ...place, width } });
      layout.scenery(water, { ...calm, variant: 'rounded_rectangle', fill: 'sky' }, frame);
      const [x, y] = [middle.x + boatWidth / 2, middle.y + 40];
      const paper = { ...calm, fill: 'white' } as const;
      const sail = { x: x - 10, y: y - 440, width: 190, height: 310 };
      const jib = { x: x - 170, y: y - 370, width: 140, height: 240 };
      layout.scenery(
        { x: x - 26, y: y - 460, width: 12, height: 360 },
        { ...calm, fill: 'sand' },
        frame,
      );
      layout.scenery(sail, { ...paper, variant: 'triangle' }, frame);
      layout.scenery(jib, { ...paper, variant: 'triangle' }, frame);
      const hull = { x: x - 200, y: y - 110, width: 400, height: 110 };
      layout.scenery(hull, { ...calm, variant: 'trapezoid', fill: 'lilac', rotation: 180 }, frame);
      right.draw({ ...spot, place: { ...place, x: middle.x + boatWidth + gap, width } });
    },
  };
}
