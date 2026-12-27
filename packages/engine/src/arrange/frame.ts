import { orderBetween, type Id, type Rect } from '@zukumi/model';
import { grow } from '../geometry.ts';
import type { Layered } from './layers.ts';
import { boundsOf } from './units.ts';

export interface FramePlan {
  readonly rect: Rect;
  /** The frame that already holds the whole selection. */
  readonly parent: Id | null;
  /** Below everything the new frame holds. */
  readonly order: string;
  /** Objects whose parent becomes the new frame. They stay where they are. */
  readonly content: readonly Id[];
}

const MARGIN = 40;

/**
 * A frame around the selected objects. It also takes in what lies completely within it. The layers
 * run from bottom to top and contain the selection.
 */
export function frameAround(
  selected: ReadonlySet<Id>,
  layers: readonly Layered[],
): FramePlan | null {
  const chosen = layers.filter(({ id }) => selected.has(id));
  if (chosen.length === 0) return null;
  const rect = grow(boundsOf(chosen), MARGIN);
  const holders = holdersIn(layers);
  const [first = [], ...rest] = chosen.map(({ id }) => holders(id));
  const parent = first.find((holder) => rest.every((others) => others.includes(holder))) ?? null;
  const siblings = layers.filter((layer) => layer.parent === parent);
  const isHeld = (layer: Layered): boolean => selected.has(layer.id) || encloses(rect, layer.rect);
  const held = new Set(siblings.filter(isHeld).map(({ id }) => id));
  const fromOtherFrames = chosen.filter(
    ({ id }) => !holders(id).some((holder) => held.has(holder) || selected.has(holder)),
  );
  return {
    rect,
    parent,
    order: orderBelow(held, siblings),
    content: [...new Set([...held, ...fromOtherFrames.map(({ id }) => id)])],
  };
}

/** Finds the frames around an object, from the innermost to the outermost. */
function holdersIn(layers: readonly Layered[]): (id: Id) => Id[] {
  const parents = new Map(layers.map(({ id, parent }) => [id, parent]));
  return function holdersOf(id): Id[] {
    const parent = parents.get(id) ?? null;
    return parent === null ? [] : [parent, ...holdersOf(parent)];
  };
}

/** Key below the lowest of the held siblings, or above all siblings if none is held. */
function orderBelow(held: ReadonlySet<Id>, siblings: readonly Layered[]): string {
  const lowest = siblings.findIndex(({ id }) => held.has(id));
  const index = lowest === -1 ? siblings.length : lowest;
  return orderBetween(siblings[index - 1]?.order ?? null, siblings[index]?.order ?? null);
}

function encloses(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}
