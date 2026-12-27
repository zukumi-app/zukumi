import { expect, it } from 'vitest';
import { isInPlainView, rectOnCanvas, viewOfRect, visibleRect } from './visible-rect';

const canvas = { width: 800, height: 600 };

it('with a zoom of two should see half as much of the board', () => {
  expect(visibleRect({ center: { x: 100, y: 50 }, zoom: 2 }, canvas)).toEqual({
    x: -100,
    y: -100,
    width: 400,
    height: 300,
  });
});

it('with a part in view should know where it lies on the canvas', () => {
  const rect = { x: 0, y: 0, width: 100, height: 50 };

  expect(rectOnCanvas(rect, { center: { x: 0, y: 0 }, zoom: 2 }, canvas)).toEqual({
    x: 400,
    y: 300,
    width: 200,
    height: 100,
  });
});

it('with a large area should show all of it with a margin', () => {
  const view = viewOfRect({ x: 0, y: 0, width: 6_200, height: 1_000 }, canvas);

  expect(view).toEqual({ center: { x: 3_100, y: 500 }, zoom: 0.1 });
});

it('with a small area should not enlarge it', () => {
  expect(viewOfRect({ x: 0, y: 0, width: 10, height: 10 }, canvas).zoom).toBe(1);
});

it.each([
  ['in the open', { x: 100, y: 100, width: 200, height: 200 }, true],
  ['at the edge', { x: 0, y: 0, width: 200, height: 200 }, true],
  ['partly outside', { x: 700, y: 100, width: 200, height: 200 }, false],
  ['partly under a bar', { x: 100, y: 450, width: 200, height: 100 }, false],
])(
  'WRK-06 AK5: with a note %s should know whether everybody sees all of it',
  (_, rect, expected) => {
    const bar = { x: 0, y: 540, width: 800, height: 60 };

    expect(isInPlainView(rect, { width: 800, height: 600 }, [bar])).toBe(expected);
  },
);
