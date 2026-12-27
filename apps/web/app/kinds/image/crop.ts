import { turnPoint, type ImageProps, type Rect } from '@zukumi/model';

/** What is cut off at each side, in percent of the whole picture. */
export interface Cut {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export type CutSide = keyof Cut;
export const cutSides: readonly CutSide[] = ['left', 'top', 'right', 'bottom'];

const opposite = { left: 'right', top: 'bottom', right: 'left', bottom: 'top' } as const;
/** Less than this would leave nothing to take hold of. */
const smallestRest = 1;

export function cutOf({ x, y, width, height }: Rect): Cut {
  return {
    left: rounded(x * 100),
    top: rounded(y * 100),
    right: rounded((1 - x - width) * 100),
    bottom: rounded((1 - y - height) * 100),
  };
}

/** Moves one side, as far as the opposite one leaves room. */
export function withSide(cut: Cut, side: CutSide, percent: number): Cut {
  const most = 100 - smallestRest - cut[opposite[side]];
  return { ...cut, [side]: rounded(Math.min(most, Math.max(0, percent))) };
}

/** The part that stays keeps its place and its scale, also in a turned picture. */
export function cropped(
  props: Pick<ImageProps, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'crop'>,
  { left, top, right, bottom }: Cut,
): Pick<ImageProps, 'x' | 'y' | 'width' | 'height' | 'crop'> {
  const before = props.crop;
  const crop = {
    x: left / 100,
    y: top / 100,
    width: (100 - left - right) / 100,
    height: (100 - top - bottom) / 100,
  };
  const [perShareX, perShareY] = [props.width / before.width, props.height / before.height];
  const [width, height] = [crop.width * perShareX, crop.height * perShareY];
  const center = { x: props.x + props.width / 2, y: props.y + props.height / 2 };
  const unturned = {
    x: props.x + (crop.x - before.x) * perShareX + width / 2,
    y: props.y + (crop.y - before.y) * perShareY + height / 2,
  };
  const { x, y } = turnPoint(unturned, center, props.rotation);
  return { x: x - width / 2, y: y - height / 2, width, height, crop };
}

function rounded(percent: number): number {
  return Math.round(percent * 10) / 10;
}
