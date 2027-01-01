import type { PathCommand, Point } from '@zukumi/model';
import { expect, it } from 'vitest';
import { linesAlong, toothHeight } from './line-styles.ts';
import { ellipsePath, rectanglePath } from './paths.ts';
import { loadLaterParts } from '../later/index.ts';

await loadLaterParts();

const width = 2;
const height = toothHeight(width);

function toothed(path: readonly PathCommand[], strokeWidth = width): Point[] {
  const [line] = linesAlong(path, { color: 'ink', width: strokeWidth, style: 'zigzag' });
  return (line?.path ?? []).flatMap((command) =>
    command[0] === 'Z' ? [] : [{ x: Number(command.at(-2)), y: Number(command.at(-1)) }],
  );
}

function level(length: number): PathCommand[] {
  return [
    ['M', 0, 0],
    ['L', length, 0],
  ];
}

it('OBJ-04 AK5: with teeth on an open line should swing evenly around its middle', () => {
  const teeth = toothed(level(200)).slice(2, -2);

  const steps = teeth.slice(1).map(({ x }, index) => (x - (teeth[index]?.x ?? 0)).toFixed(6));
  expect(new Set(teeth.map(({ y }) => Math.abs(y)))).toEqual(new Set([height / 2]));
  expect(new Set(steps).size).toBe(1);
});

it('OBJ-04 AK5: with teeth on an open line should keep a straight piece at both ends for the tips', () => {
  const points = toothed(level(200));

  expect([...points.slice(0, 2), ...points.slice(-2)].map(({ x, y }) => [x, y])).toEqual([
    [0, 0],
    [12, 0],
    [188, 0],
    [200, 0],
  ]);
});

it('OBJ-04 AK5: with no room between both ends should stay straight', () => {
  expect(toothed(level(30)).map(({ x }) => x)).toEqual([0, 30]);
});

it('OBJ-03 AK1: with teeth around an area should reach inwards and keep every corner', () => {
  const corners = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 80 },
    { x: 0, y: 80 },
  ];

  const points = toothed(rectanglePath({ x: 0, y: 0, width: 120, height: 80 }));

  expect(points).toEqual(expect.arrayContaining(corners));
  expect(points.every(({ x, y }) => x >= 0 && x <= 120 && y >= 0 && y <= 80)).toBe(true);
});

it('OBJ-03 AK1: with a thick line around a star should give every side the same teeth and more than one', () => {
  const corners = Array.from(Array(10).keys(), (index) => {
    const [radius, angle] = [index % 2 === 0 ? 80 : 32, (index * Math.PI) / 5];
    return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) };
  });
  const star: PathCommand[] = [
    ...corners.map(({ x, y }, index): PathCommand => [index === 0 ? 'M' : 'L', x, y]),
    ['Z'],
  ];

  const points = toothed(star, 4);

  const at = corners.map((corner) =>
    points.findIndex(({ x, y }) => Math.hypot(x - corner.x, y - corner.y) < 0.001),
  );
  const between = [...at.slice(1), points.length].map((next, index) => next - (at[index] ?? 0) - 1);
  expect(new Set(between).size).toBe(1);
  expect(between[0]).toBeGreaterThanOrEqual(4);
});

it('OBJ-03 AK1: with teeth around an ellipse should have no gap where they began', () => {
  const points = toothed(ellipsePath({ x: -50, y: -50, width: 100, height: 100 }));

  const angles = points.map(({ x, y }) => Math.atan2(y, x)).sort((a, b) => a - b);
  const gaps = angles.slice(1).map((angle, index) => angle - (angles[index] ?? 0));
  expect(Math.max(...gaps)).toBeLessThan(0.2);
});
