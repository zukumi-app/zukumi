import { expect, it } from 'vitest';
import { placeNotices } from './place-notices';

const canvas = { width: 1280, height: 660 };
const notice = { width: 260, height: 48 };
const toolbar = { x: 408, y: 576, width: 464, height: 72 };
const zoom = { x: 1076, y: 600, width: 192, height: 48 };

it('with a toolbar should stand 12 px above it', () => {
  expect(placeNotices(notice, canvas, [toolbar, zoom], [])).toEqual({ x: 510, y: 516 });
});

it('with no bar should stand 24 px above the lower edge', () => {
  expect(placeNotices(notice, canvas, [], [])).toEqual({ x: 510, y: 588 });
});

it('with several notices should grow upwards', () => {
  const three = { width: 260, height: 160 };

  expect(placeNotices(three, canvas, [toolbar], []).y).toBe(404);
});

it('with the selected object above the toolbar should move to the side', () => {
  const selected = { x: 540, y: 400, width: 200, height: 170 };

  expect(placeNotices(notice, canvas, [toolbar, zoom], [selected])).toEqual({ x: 12, y: 588 });
});

it('with a selection across the lower half should move to the upper edge', () => {
  const selected = { x: 0, y: 330, width: 1280, height: 330 };

  expect(placeNotices(notice, canvas, [toolbar, zoom], [selected])).toEqual({ x: 510, y: 12 });
});

it('with a phone and a bar at the upper edge should stay clear of both and of the selection', () => {
  const phone = { width: 390, height: 788 };
  const bars = [
    { x: 15, y: 704, width: 361, height: 72 },
    { x: 322, y: 12, width: 56, height: 104 },
  ];
  const selected = { x: 95, y: 600, width: 200, height: 100 };

  expect(placeNotices({ width: 366, height: 60 }, phone, bars, [selected])).toEqual({
    x: 12,
    y: 128,
  });
});

it('with a selection that fills the canvas should at least keep the bars free', () => {
  const selected = { x: -500, y: -500, width: 3000, height: 3000 };

  expect(placeNotices(notice, canvas, [toolbar], [selected])).toEqual({ x: 510, y: 516 });
});
