import { frameSides, type FrameSide, type PathCommand } from '@zukumi/model';
import { range } from '../range.ts';
import { type FrameForm, sidePath } from './frame-edges.ts';
import { pathBeside } from './ornate-lines.ts';

/**
 * Both lines along the double sides of a frame, the second one within it. Sides next to each other
 * are one way, so that their inner lines meet in the corner.
 */
export function doubleSides(form: FrameForm, distance: number): PathCommand[][] {
  const sideAt = (index: number): FrameSide => frameSides[index % 4] ?? 'top';
  const isDouble = (index: number): boolean => form.edges[sideAt(index)] === 'double';
  return range(4)
    .filter((index) => isDouble(index) && !isDouble(index + 3))
    .flatMap((first) => {
      const count = range(4).findIndex((step) => !isDouble(first + step));
      const outer = range(count).flatMap((step) =>
        sidePath(form, sideAt(first + step)).slice(step === 0 ? 0 : 1),
      );
      return [outer, pathBeside(outer, distance)];
    });
}
