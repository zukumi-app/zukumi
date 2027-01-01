import type { FrameCorners, FrameEdge, FrameSide, Style } from '@zukumi/model';
import type { SharedStyle } from './shared-style';

type Sides = FrameSide | 'all';

const edgeParts = {
  top: 'edgeTop',
  right: 'edgeRight',
  bottom: 'edgeBottom',
  left: 'edgeLeft',
} as const;
const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' } as const;

/** The edge the frames have there. Nothing if they or their sides differ. */
export function edgeAt(style: SharedStyle, side: Sides): FrameEdge | undefined {
  if (side !== 'all') return style[edgeParts[side]];
  const { edgeTop, edgeRight, edgeBottom, edgeLeft } = style;
  return [edgeRight, edgeBottom, edgeLeft].every((edge) => edge === edgeTop) ? edgeTop : undefined;
}

export function edgeFor(edge: FrameEdge, side: Sides): Style {
  if (side !== 'all') return { [edgeParts[side]]: edge };
  return { edgeTop: edge, edgeRight: edge, edgeBottom: edge, edgeLeft: edge };
}

/** What both corners at a side look like, or all of them. Nothing if they differ. */
export function cornersAt(style: SharedStyle, side: Sides): FrameCorners | undefined {
  const { corners, cornersAt: place } = style;
  if (corners === 'square' || place === 'all' || place === side) return corners;
  return place !== undefined && side !== 'all' && place === opposite[side] ? 'square' : undefined;
}

/** Corners at one side look like this alone, all others are square then. */
export function cornersFor(corners: FrameCorners, side: Sides): Style {
  return { corners, cornersAt: side };
}
