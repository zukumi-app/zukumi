import type { Point } from '../layout.ts';
import { areas, type AreaColor } from './areas.ts';
import { gap, roomFor, type Block, type Spot } from './block.ts';

interface Bone {
  readonly name: string;
  readonly fill: AreaColor;
}

interface Fishbone {
  readonly problem: string;
  readonly above: readonly Bone[];
  readonly below: readonly Bone[];
}

const title = { width: 380, height: 72 };
/** How far a bone leans towards the head. */
const lean = 120;
const headWidth = 420;

/** A problem as the head, with bones for the kinds of causes and room for notes beside each. */
export function fishbone({ problem, above, below }: Fishbone): Block {
  const columns = Math.max(above.length, below.length);
  const head = areas({ grid: [problem], fills: { [problem]: 'salmon' } });
  return {
    size: {
      width: columns * (lean + roomFor(2)) + headWidth,
      height: 2 * (title.height + roomFor(2)),
    },
    draw(spot) {
      const { layout, place, frame } = spot;
      const width = (place.width - headWidth) / columns;
      const middle = place.y + place.height / 2;
      const neck = { x: place.x + place.width - headWidth, y: middle };
      layout.line({ x: place.x, y: middle }, neck, frame);
      above.forEach((bone, index) => {
        drawBone(spot, bone, { x: place.x + index * width, y: place.y }, middle);
      });
      below.forEach((bone, index) => {
        const y = place.y + place.height - title.height;
        drawBone(spot, bone, { x: place.x + index * width, y }, middle);
      });
      const height = roomFor(2);
      head.draw({ ...spot, place: { ...neck, y: middle - height / 2, width: headWidth, height } });
    },
  };
}

function drawBone(
  { layout, frame }: Spot,
  { name, fill }: Bone,
  { x, y }: Point,
  spine: number,
): void {
  layout.area(name, { x, y, ...title }, fill, frame);
  const edge = y < spine ? y + title.height : y;
  layout.line({ x: x + gap, y: edge }, { x: x + gap + lean, y: spine }, frame);
}
