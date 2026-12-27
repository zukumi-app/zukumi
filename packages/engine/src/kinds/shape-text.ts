import type { Rect, ShapeProps } from '@zukumi/model';

type Area = (width: number, height: number) => Rect;

/** Rectangles within the outlines, as large as text needs them. */
const areas: Readonly<Record<ShapeProps['variant'], Area>> = {
  rectangle: shares(0, 0, 1, 1),
  rounded_rectangle: shares(0, 0, 1, 1),
  ellipse: shares(0.1465, 0.1465, 0.8535, 0.8535),
  diamond: shares(0.25, 0.25, 0.75, 0.75),
  triangle: shares(0.25, 0.5, 0.75, 1),
  parallelogram: shares(0.2, 0, 0.8, 1),
  trapezoid: shares(0.2, 0, 0.8, 1),
  pentagon: shares(0.191, 0.237, 0.809, 1),
  hexagon: shares(0.25, 0, 0.75, 1),
  octagon: shares(0.1465, 0.1465, 0.8535, 0.8535),
  star: shares(0.31, 0.383, 0.69, 0.763),
  // The head begins where it is as high as the shaft.
  arrow: (width, height) => ({
    x: 0,
    y: height / 4,
    width: width - Math.min(width, height) / 4,
    height: height / 2,
  }),
  process: shares(0.1, 0, 0.9, 1),
  speech_bubble: shares(0, 0, 1, 0.8),
  // From the front edge of the lid down to half of the curve below.
  cylinder: (width, height) => {
    const lid = Math.min(width * LID_SHARE, height / 4);
    return { x: 0.07 * width, y: 2 * lid, width: 0.86 * width, height: height - 2.5 * lid };
  },
};

const LID_SHARE = 0.15;
const LEAST_CYLINDER_SHARE = 0.375;

/** The least height of a shape that leaves this much of it for text. */
export function heightFor(variant: ShapeProps['variant'], width: number, needed: number): number {
  if (variant === 'cylinder') {
    // The lid only grows until it has its usual proportions.
    return Math.min(needed / LEAST_CYLINDER_SHARE, needed + 2.5 * LID_SHARE * width);
  }
  return needed / textAreaOf(variant, width, 1).height;
}

/** Where text fits into a shape, from its top left corner. */
export function textAreaOf(variant: ShapeProps['variant'], width: number, height: number): Rect {
  return areas[variant](width, height);
}

function shares(left: number, top: number, right: number, bottom: number): Area {
  return (width, height) => ({
    x: left * width,
    y: top * height,
    width: (right - left) * width,
    height: (bottom - top) * height,
  });
}
