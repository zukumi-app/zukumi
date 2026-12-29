import { clamp, type Size } from '../geometry.ts';
import type { View } from './view.ts';

/** On the way to another place. */
export interface Glide {
  readonly to: View;
  readonly duration: number;
  /** What to show after a share of the time between 0 and 1. */
  readonly at: (share: number) => View;
}

/** Milliseconds for a short way and at most. */
const SHORTEST = 200;
const LONGEST = 400;
/** Added for each canvas on the way. */
const PER_CANVAS = 40;
/** A longer way zooms out in between, so that people see where it leads. At most by this factor more. */
const MOST_ZOOMED_OUT = 4;

/** Sets off fast and comes softly to rest. Ends exactly at the given view. */
export function glideBetween(from: View, to: View, size: Size): Glide {
  const by = { x: to.center.x - from.center.x, y: to.center.y - from.center.y };
  const canvases = Math.hypot(by.x / size.width, by.y / size.height) * Math.min(from.zoom, to.zoom);
  const zoomedOut = clamp(canvases - 1, 0, MOST_ZOOMED_OUT);
  const isZooming = Math.abs(to.zoom / from.zoom - 1) > 0.001;
  return {
    to,
    duration: Math.min(LONGEST, SHORTEST + PER_CANVAS * canvases),
    at: (share) => {
      const done = 1 - (1 - share) ** 3;
      const zoom = from.zoom * (to.zoom / from.zoom) ** done;
      // While the zoom changes, this keeps everything on a straight way across the canvas.
      const way = isZooming ? (1 / zoom - 1 / from.zoom) / (1 / to.zoom - 1 / from.zoom) : done;
      return {
        center: { x: from.center.x + by.x * way, y: from.center.y + by.y * way },
        zoom: zoom / (1 + zoomedOut * Math.sin(Math.PI * done)),
      };
    },
  };
}
