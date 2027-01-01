import {
  decodeStroke,
  inkColors,
  isFreeColor,
  markerColors,
  type StrokePoint,
  type StrokeProps,
} from '@zukumi/model';
import { halfWidth } from '../strokes/drawing.ts';
import { distanceToStroke } from '../strokes/distance.ts';
import { ribbonOf } from '../strokes/ribbon.ts';
import type { ColorName } from './draw-item.ts';
import { inkName } from './ink-name.ts';
import type { KindView } from './kind-view.ts';
import { noText } from './no-text.ts';

/** The pen presses as hard as it can. */
const STRONGEST = 1;

const known = new WeakMap<StrokeProps, readonly StrokePoint[]>();

/** Reading the bytes takes a moment, so it happens once for every version of a line. */
export function pointsOf(props: StrokeProps): readonly StrokePoint[] {
  const points = known.get(props) ?? decodeStroke(props.points);
  known.set(props, points);
  return points;
}

/** Both tools have colours of their own, some of them with the same name. */
function colorOf({ tool, color }: StrokeProps): ColorName {
  if (isFreeColor(color)) return tool === 'marker' ? `marker-${color}` : inkName(color);
  if (tool === 'marker') {
    return `marker-${markerColors.find((each) => each === color) ?? 'yellow'}`;
  }
  return inkName(inkColors.find((each) => each === color) ?? 'ink');
}

export const strokeView: KindView<'stroke'> = {
  textBox: noText,

  draw: ({ props }) => [
    {
      type: 'ribbon',
      points: ribbonOf(pointsOf(props), props.width),
      color: colorOf(props),
      isMarker: props.tool === 'marker',
    },
  ],

  hit({ props }, point, tolerance) {
    const distance = distanceToStroke(pointsOf(props), props.width, point);
    return distance <= tolerance ? { type: 'body' } : null;
  },

  opacity: () => 1,

  overhang: ({ props }) => halfWidth(props.width, STRONGEST),
};
