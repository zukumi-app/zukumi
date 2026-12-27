import { orderRun, type Id, type Rect } from '@zukumi/model';
import { intersects } from '../geometry.ts';

/** An object as its layer sees it. Only objects with the same parent have an order among them. */
export interface Layered {
  readonly id: Id;
  readonly rect: Rect;
  readonly parent: Id | null;
  readonly order: string;
}

/** `front` and `back` pass overlapping objects only, `top` and `bottom` pass all of them. */
export type LayerChange = 'front' | 'back' | 'top' | 'bottom';

/**
 * New order keys that put the selected objects above or below others with the same parent. Among
 * themselves they keep their order. The layers run from bottom to top.
 */
export function changeLayers(
  selected: ReadonlySet<Id>,
  layers: readonly Layered[],
  change: LayerChange,
): Map<Id, string> {
  const parents = new Set(layers.filter(({ id }) => selected.has(id)).map(({ parent }) => parent));
  return new Map(
    [...parents].flatMap((parent) => {
      const siblings = layers.filter((layer) => layer.parent === parent);
      return changeSiblings(selected, siblings, change);
    }),
  );
}

function changeSiblings(
  selected: ReadonlySet<Id>,
  siblings: readonly Layered[],
  change: LayerChange,
): [Id, string][] {
  const isUpwards = change === 'top' || change === 'front';
  const passesAll = change === 'top' || change === 'bottom';
  const chosen = [...siblings.entries()].filter(([, { id }]) => selected.has(id));
  const isPassed = (other: Layered, place: number): boolean =>
    !selected.has(other.id) &&
    chosen.some(
      ([own, { rect }]) =>
        (isUpwards ? own < place : own > place) && (passesAll || intersects(rect, other.rect)),
    );
  const last = isUpwards ? siblings.findLastIndex(isPassed) : siblings.findIndex(isPassed);
  if (last === -1) return [];

  // Selected objects beyond the last passed one are where they should be.
  const isMoving = ({ id }: Layered, place: number): boolean =>
    selected.has(id) && (isUpwards ? place < last : place > last);
  const split = isUpwards ? last + 1 : last;
  return keysBetween(
    siblings.slice(0, split).filter((layer, place) => !isMoving(layer, place)),
    siblings.filter(isMoving),
    siblings.slice(split).filter((layer, place) => !isMoving(layer, split + place)),
  );
}

/** Objects above that share the key of the one below get a new key too, to make room. */
export function keysBetween(
  below: readonly Pick<Layered, 'id' | 'order'>[],
  moving: readonly Pick<Layered, 'id' | 'order'>[],
  above: readonly Pick<Layered, 'id' | 'order'>[],
): [Id, string][] {
  const lower = below.at(-1)?.order ?? null;
  const free = lower === null ? 0 : above.findIndex(({ order }) => order > lower);
  const tied = free === -1 ? above : above.slice(0, free);
  const upper = free === -1 ? null : (above[free]?.order ?? null);
  const keyed = [...moving, ...tied];
  const keys = orderRun(lower, upper, keyed.length);
  return keyed.flatMap(({ id }, index): [Id, string][] => {
    const key = keys[index];
    return key === undefined ? [] : [[id, key]];
  });
}
