import type { ShapeVariant } from '@zukumi/model';

/** One row of the picker. */
const limit = 5;

/** Puts the shape used last in front. Every shape is listed once. */
export function withRecent(recent: readonly ShapeVariant[], variant: ShapeVariant): ShapeVariant[] {
  return [variant, ...recent.filter((other) => other !== variant)].slice(0, limit);
}
