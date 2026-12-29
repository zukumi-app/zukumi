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
  return mappedPath(
    path,
    (value) => value * scale + by.x,
    (value) => value * scale + by.y,
  );
}

type Mapping = (value: number) => number;

/** The path with every place of it changed, along x and along y. */
export function mappedPath(
  path: readonly PathCommand[],
  across: Mapping,
  down: Mapping,
): PathCommand[] {
  return path.map((command) => mappedCommand(command, across, down));
}

function mappedCommand(command: PathCommand, across: Mapping, down: Mapping): PathCommand {
  switch (command[0]) {
    case 'M':
    case 'L':
      return [command[0], across(command[1]), down(command[2])];
    case 'Q': {
      const [kind, x1, y1, x, y] = command;
      return [kind, across(x1), down(y1), across(x), down(y)];
    }
    case 'C': {
      const [kind, x1, y1, x2, y2, x, y] = command;
      return [kind, across(x1), down(y1), across(x2), down(y2), across(x), down(y)];
    }
    case 'Z':
      return command;
  }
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
