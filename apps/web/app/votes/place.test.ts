import type { Rect } from '@zukumi/model';
import { expect, it } from 'vitest';
import { placeBelow, withButtonsBelow } from './place';

const buttons = { width: 100, height: 44 };
const canvas = { width: 800, height: 600 };
const note = { x: 300, y: 200, width: 200, height: 200 };

it('with room below should stand under the middle of the object', () => {
  expect(placeBelow(note, buttons, canvas, { obstacles: [] })).toEqual({ x: 350, y: 436 });
});

it('with the toolbar below should move into the object', () => {
  const toolbar = { x: 200, y: 430, width: 400, height: 60 };

  expect(placeBelow(note, buttons, canvas, { obstacles: [toolbar] })).toEqual({ x: 350, y: 344 });
});

it('with buttons for fingers should count them to the object', () => {
  const large = { width: 120, height: 56 };
  const { y } = placeBelow(note, large, canvas, { obstacles: [] });

  const whole = withButtonsBelow(note);

  expect(whole.y + whole.height).toBe(y + large.height);
});

it('with an object that reaches out of the view should stay visible', () => {
  const large = { x: -500, y: 100, width: 600, height: 2000 };

  expect(placeBelow(large, buttons, canvas, { obstacles: [] })).toEqual({ x: 12, y: 544 });
});

it('BAR-06 AK3: with bars all around on a small page should stand where the buttons can be reached', () => {
  const small = { width: 320, height: 200 };
  const large = { x: 60, y: 0, width: 200, height: 200 };
  const [view, tools] = [
    { x: 132, y: 125, width: 176, height: 48 },
    { x: 12, y: 185, width: 296, height: 60 },
  ];

  const place = placeBelow(large, { width: 114, height: 48 }, small, { obstacles: [view, tools] });

  expect(place).toEqual({ x: 103, y: 73 });
});

it.each([0, 15, 30, 45, 57])(
  'BAR-06 AK3: with 400 % zoom and the bars scrolled by %i pixels should stand under none of them',
  (scrolled) => {
    const small = { width: 320, height: 200 };
    const large = { x: 60, y: 0, width: 200, height: 200 };
    const votes = { width: 116, height: 48 };
    const others = [
      { x: 12, y: 12 - scrolled, width: 296, height: 101 },
      { x: 132, y: 125 - scrolled, width: 176, height: 48 },
      { x: 12, y: 185 - scrolled, width: 296, height: 60 },
    ];
    const own = { x: 12, y: 117 - scrolled, width: 296, height: 48 };

    const place = placeBelow(large, votes, small, { obstacles: others, ownBar: own });

    expect(others.filter((bar) => isCovered({ ...place, ...votes }, bar))).toEqual([]);
    expect(isCovered({ ...place, ...votes }, { x: 0, y: 0, ...small })).toBe(true);
  },
);

const isCovered = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

it.each([
  {
    phone: '844 px wide',
    canvas: { width: 844, height: 334 },
    note: { x: 169, y: 56, width: 194, height: 194 },
    bar: { x: 12, y: 190, width: 744, height: 48 },
    others: [
      { x: 54, y: 12, width: 548, height: 44 },
      { x: 69, y: 250, width: 706, height: 72 },
      { x: 656, y: 68, width: 176, height: 48 },
    ],
  },
  {
    phone: '740 px wide',
    canvas: { width: 740, height: 304 },
    note: { x: 149, y: 56, width: 164, height: 164 },
    bar: { x: 12, y: 168, width: 716, height: 48 },
    others: [
      { x: 96, y: 12, width: 548, height: 44 },
      { x: 13, y: 220, width: 714, height: 72 },
      { x: 552, y: 68, width: 176, height: 48 },
    ],
  },
  {
    phone: '667 px wide',
    canvas: { width: 667, height: 319 },
    note: { x: 93, y: 56, width: 179, height: 179 },
    bar: { x: 12, y: 183, width: 643, height: 48 },
    others: [
      { x: 60, y: 12, width: 548, height: 44 },
      { x: 12, y: 235, width: 643, height: 72 },
      { x: 479, y: 68, width: 176, height: 48 },
    ],
  },
  {
    phone: '667 px wide and a note larger than the view',
    canvas: { width: 667, height: 319 },
    note: { x: 0, y: -39, width: 368, height: 368 },
    bar: { x: 12, y: 183, width: 643, height: 48 },
    others: [
      { x: 60, y: 12, width: 548, height: 44 },
      { x: 12, y: 235, width: 643, height: 72 },
      { x: 479, y: 68, width: 176, height: 48 },
    ],
  },
  {
    phone: '932 px wide and a note larger than the view',
    canvas: { width: 932, height: 374 },
    note: { x: 114, y: -50, width: 484, height: 484 },
    bar: { x: 12, y: 230, width: 744, height: 48 },
    others: [
      { x: 192, y: 12, width: 548, height: 44 },
      { x: 113, y: 290, width: 706, height: 72 },
      { x: 864, y: 68, width: 56, height: 168 },
    ],
  },
])(
  'WRK-07 AK2: with a phone held sideways, $phone, should stand on the note right above its bar',
  (phone) => {
    const { bar, others } = phone;
    const votes = { width: 116, height: 48 };

    const place = placeBelow(phone.note, votes, phone.canvas, { obstacles: others, ownBar: bar });

    expect(place.y + votes.height).toBe(bar.y - 4);
    expect(isCovered({ ...place, ...votes }, phone.note)).toBe(true);
    expect([...others, bar].filter((area) => isCovered({ ...place, ...votes }, area))).toEqual([]);
  },
);
