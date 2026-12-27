import type { Rect } from '@zukumi/model';
import type { PathCommand } from './draw-item.ts';

/** In the notation of SVG, which the canvas reads as well. */
export function pathData(path: readonly PathCommand[]): string {
  return path.map(([kind, ...numbers]) => kind + numbers.map(rounded).join(' ')).join('');
}

/** Three digits are enough for every output. */
export function rounded(value: number): string {
  // Adding zero turns a negative zero into a plain one.
  return String(Math.round(value * 1_000) / 1_000 + 0);
}

export function rectanglePath({ x, y, width, height }: Rect): PathCommand[] {
  return [
    ['M', x, y],
    ['L', x + width, y],
    ['L', x + width, y + height],
    ['L', x, y + height],
    ['Z'],
  ];
}

/** Clockwise from the end of the upper left corner. The shader draws it in one piece. */
export function roundedPath({ x, y, width, height }: Rect, radius: number): PathCommand[] {
  const corner = Math.min(radius, width / 2, height / 2);
  const control = corner * (1 - ROUNDNESS);
  const [right, bottom] = [x + width, y + height];
  return [
    ['M', x + corner, y],
    ['L', right - corner, y],
    ['C', right - control, y, right, y + control, right, y + corner],
    ['L', right, bottom - corner],
    ['C', right, bottom - control, right - control, bottom, right - corner, bottom],
    ['L', x + corner, bottom],
    ['C', x + control, bottom, x, bottom - control, x, bottom - corner],
    ['L', x, y + corner],
    ['C', x, y + control, x + control, y, x + corner, y],
    ['Z'],
  ];
}

/** The path at another size, and moved afterwards. */
export function placedPath(
  path: readonly PathCommand[],
  scale: number,
  by: { readonly x: number; readonly y: number },
): PathCommand[] {
  return path.map((command) => {
    const [kind, ...numbers] = command;
    const placed = numbers.map((value, at) => value * scale + (at % 2 === 0 ? by.x : by.y));
    // As many numbers as before, which the compiler cannot count.
    return [kind, ...placed] as unknown as PathCommand;
  });
}

export function diamondPath({ x, y, width, height }: Rect): PathCommand[] {
  return [
    ['M', x + width / 2, y],
    ['L', x + width, y + height / 2],
    ['L', x + width / 2, y + height],
    ['L', x, y + height / 2],
    ['Z'],
  ];
}

/** Distance of the control points that makes four curves a circle, as a share of the radius. */
const ROUNDNESS = 0.5523;

export function ellipsePath({ x, y, width, height }: Rect): PathCommand[] {
  const [radiusX, radiusY] = [width / 2, height / 2];
  const [centerX, centerY] = [x + radiusX, y + radiusY];
  const [controlX, controlY] = [radiusX * ROUNDNESS, radiusY * ROUNDNESS];
  const [right, bottom] = [x + width, y + height];
  return [
    ['M', centerX, y],
    ['C', centerX + controlX, y, right, centerY - controlY, right, centerY],
    ['C', right, centerY + controlY, centerX + controlX, bottom, centerX, bottom],
    ['C', centerX - controlX, bottom, x, centerY + controlY, x, centerY],
    ['C', x, centerY - controlY, centerX - controlX, y, centerX, y],
    ['Z'],
  ];
}
