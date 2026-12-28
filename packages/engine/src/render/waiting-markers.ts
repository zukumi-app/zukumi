import type { Rect } from '@zukumi/model';
import { intersects } from '../geometry.ts';
import type { InstanceList, Run } from './instances.ts';

/** A group in the form the graphics card reads. */
interface Encoded {
  readonly data: Uint32Array;
  readonly runs: readonly Run[];
}

/** Every marker is compared with all that comes next, so there must not be too many of them. */
const MOST_WAITING = 64;
/** Board units a shadow reaches further than its paper: to the sides, and downwards. */
const SHADOW = { beside: 8, below: 32 };

/**
 * A marker needs calls of its own on the graphics card. Until something covers it, it can just as well
 * wait for others, so that notes and markers in turns do not need a call for each of them.
 */
export class WaitingMarkers {
  readonly #list: InstanceList;
  #markers: { readonly encoded: Encoded; readonly bounds: Rect }[] = [];

  constructor(list: InstanceList) {
    this.#list = list;
  }

  append(encoded: Encoded, bounds: Rect): void {
    if (encoded.runs.some(({ look }) => look === 'marker')) {
      if (this.#markers.length === MOST_WAITING) this.release();
      this.#markers.push({ encoded, bounds });
      return;
    }
    const reach = {
      x: bounds.x - SHADOW.beside,
      y: bounds.y - SHADOW.beside,
      width: bounds.width + 2 * SHADOW.beside,
      height: bounds.height + SHADOW.beside + SHADOW.below,
    };
    if (this.#markers.some((marker) => intersects(marker.bounds, reach))) this.release();
    this.#list.append(encoded.data, encoded.runs);
  }

  release(): void {
    for (const { encoded } of this.#markers) this.#list.append(encoded.data, encoded.runs);
    this.#markers = [];
  }
}
