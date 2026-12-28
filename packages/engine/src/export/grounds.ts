import type { Rect } from '@zukumi/model';
import { intersects, type Matrix, transformed } from '../geometry.ts';
import type { DrawGroup, DrawItem, PathCommand } from '../kinds/draw-item.ts';
import { rectanglePath, roundedPath } from '../kinds/paths.ts';
import { isBrightGround, markerShine } from '../render/marker-look.ts';
import { type Palette, parseColor } from '../render/palette.ts';
import { sheetLook } from '../render/paper-look.ts';
import { raisedSheet } from './raised-sheet.ts';

/** An area that hides what lies below it. */
export interface Ground {
  readonly path: readonly PathCommand[];
  /** From the area to the drawing whose marker lies on it. */
  readonly matrix: Matrix;
  /** Null for a picture, which can be anything. */
  readonly isBright: boolean | null;
}

type Area = Ground & { readonly bounds: Rect };

/**
 * Remembers the areas drawn so far, for markers that treat bright and dark ground differently. Nothing
 * is remembered in a scheme where they do not.
 */
export class Grounds {
  readonly #palette: Palette;
  readonly #isRaised: boolean;
  readonly #areas: Area[] = [];

  constructor(palette: Palette, isRaised: boolean) {
    this.#palette = palette;
    this.#isRaised = isRaised;
  }

  add(group: DrawGroup): void {
    if (markerShine[this.#palette.theme] === 0) return;
    const { matrix, bounds } = group;
    for (const item of group.items) {
      const path = this.#outlineOf(item, group);
      const isBright = this.#isBright(item, group);
      if (path === null || isBright === undefined) continue;
      this.#areas.push({ path, matrix, isBright, bounds });
    }
  }

  /** What lies below a drawing, from bottom to top. */
  below({ matrix, bounds }: Pick<DrawGroup, 'matrix' | 'bounds'>): Ground[] {
    return this.#areas
      .filter((area) => intersects(area.bounds, bounds))
      .map(({ path, isBright, matrix: own }) => ({
        path,
        isBright,
        matrix: seenFrom(matrix, own),
      }));
  }

  #outlineOf(item: DrawItem, { object, matrix }: DrawGroup): readonly PathCommand[] | null {
    if (item.type === 'path') return item.path;
    if (item.type === 'image') {
      return rectanglePath({ x: 0, y: 0, width: item.width, height: item.height });
    }
    if (item.type !== 'paper') return null;
    if (this.#isRaised) return raisedSheet(object, matrix, item).outline;
    const { width, height, scale } = item;
    return roundedPath({ x: 0, y: 0, width, height }, sheetLook.radius * scale);
  }

  /** Undefined if the item is no ground. */
  #isBright(item: DrawItem, { opacity }: DrawGroup): boolean | null | undefined {
    if (item.type === 'image') return null;
    if (item.type !== 'paper' && item.type !== 'path') return undefined;
    const color = item.type === 'paper' ? item.color : item.fill;
    if (color === null) return undefined;
    const own = item.type === 'paper' ? 1 : (item.opacity ?? 1);
    return isBrightGround(parseColor(this.#palette.css(color)), own * opacity) ?? undefined;
  }
}

/** A part of the ground: within an area, if there is one, and outside of all others. */
export interface Region {
  readonly inside: readonly PathCommand[] | null;
  readonly outside: readonly (readonly PathCommand[])[];
}

/** Everything bright, or everything that is not. The regions can lie on each other. */
export function regionsOf(grounds: readonly Ground[], isBright: boolean): Region[] {
  const isWanted = (ground: Ground): boolean =>
    ground.isBright === null || ground.isBright === isBright;
  const hidden = (above: readonly Ground[]): (readonly PathCommand[])[] =>
    above.filter((ground) => !isWanted(ground)).map(placed);
  const board = { inside: null, outside: hidden(grounds) };
  return [
    ...(isBright ? [] : [board]),
    ...grounds.flatMap((ground, index) =>
      isWanted(ground)
        ? [{ inside: placed(ground), outside: hidden(grounds.slice(index + 1)) }]
        : [],
    ),
  ];
}

function placed({ path, matrix }: Ground): PathCommand[] {
  const placedCommand = (command: PathCommand): PathCommand => {
    const at = (x: number, y: number): [number, number] => {
      const point = transformed(matrix, { x, y });
      return [point.x, point.y];
    };
    switch (command[0]) {
      case 'M':
        return ['M', ...at(command[1], command[2])];
      case 'L':
        return ['L', ...at(command[1], command[2])];
      case 'Q':
        return ['Q', ...at(command[1], command[2]), ...at(command[3], command[4])];
      case 'C':
        return [
          'C',
          ...at(command[1], command[2]),
          ...at(command[3], command[4]),
          ...at(command[5], command[6]),
        ];
      case 'Z':
        return command;
    }
  };
  return path.map(placedCommand);
}

/** What brings a drawing with the second matrix to its place within one with the first. */
function seenFrom([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix {
  const size = a * d - b * c;
  const [x, y] = [k - e, l - f];
  return [
    (d * g - c * h) / size,
    (a * h - b * g) / size,
    (d * i - c * j) / size,
    (a * j - b * i) / size,
    (d * x - c * y) / size,
    (a * y - b * x) / size,
  ];
}
