import type { Rect } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { isWithin, roomForBar } from './bar-place';
import { placeBar, placeBarAtLine, widthForBar, withPlatesBelow } from './bar-placing';

const canvas = { width: 1000, height: 700 };
const bar = { width: 300, height: 48 };
const toolbar = { x: 200, y: 620, width: 600, height: 72 };

it.each([
  ['space above', { x: 400, y: 300, width: 200, height: 200 }, { x: 350, y: 216 }],
  ['no space above', { x: 400, y: 20, width: 200, height: 200 }, { x: 350, y: 256 }],
  ['the left edge near', { x: 0, y: 300, width: 100, height: 100 }, { x: 12, y: 216 }],
  ['the right edge near', { x: 950, y: 300, width: 100, height: 100 }, { x: 688, y: 216 }],
  [
    'a selection that fills the canvas',
    { x: -50, y: -50, width: 1200, height: 900 },
    { x: 400, y: 12 },
  ],
])('with %s should choose the matching place', (_case, selection, place) => {
  expect(placeBar(selection, bar, { canvas, obstacles: [toolbar] })).toMatchObject(place);
});

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

it.each([
  ['fills the room above the toolbar', { x: 100, y: 48, width: 800, height: 480 }],
  ['begins at the upper edge and goes on below', { x: 100, y: 20, width: 800, height: 900 }],
  ['begins above and ends over the toolbar', { x: 100, y: -300, width: 800, height: 850 }],
  ['is as narrow as the bar', { x: 350, y: 40, width: 300, height: 500 }],
])('with a selection that %s should leave title, handles and toolbar free', (_case, selection) => {
  const { x, y, side } = placeBar(selection, bar, { canvas, obstacles: [toolbar] });

  const placed = { x, y, ...bar };
  const title = { ...selection, height: 48 };
  const lower = { ...selection, y: selection.y + selection.height - 6, height: 42 };
  expect(side).toBe('over');
  expect([title, lower, toolbar].filter((area) => intersects(area, placed))).toEqual([]);
  expect(y).toBeGreaterThanOrEqual(12);
  expect(y + bar.height).toBeLessThanOrEqual(canvas.height - 12);
});

it.each([
  ['nowhere yet', null, 'above'],
  ['below already', 'below', 'below'],
] as const)('with room on both sides and the bar %s should put it there', (_case, before, side) => {
  const selection = { x: 400, y: 300, width: 200, height: 100 };

  expect(placeBar(selection, bar, { canvas, obstacles: [toolbar] }, { before }).side).toBe(side);
});

const wide = { width: 744, height: 48 };
const window = { width: 1280, height: 664 };
const panel = { x: 920, y: 12, width: 348, height: 148 };
const zoomWithMap = { x: 996, y: 448, width: 272, height: 204 };

it.each([
  [
    'at the bottom',
    { x: 540, y: 196, width: 200, height: 200 },
    [{ x: 279, y: 592, width: 705, height: 60 }, zoomWithMap, panel],
    { x: 164, y: 112 },
  ],
  [
    'on the right',
    { x: 504, y: 202, width: 200, height: 200 },
    [
      { x: 1208, y: 12, width: 60, height: 642 },
      { ...zoomWithMap, x: 12 },
      { ...panel, x: 848 },
    ],
    { x: 92, y: 118 },
  ],
  [
    'on the left',
    { x: 576, y: 202, width: 200, height: 200 },
    [{ x: 12, y: 12, width: 60, height: 642 }, zoomWithMap, panel],
    { x: 164, y: 118 },
  ],
  [
    'at the top',
    { x: 540, y: 238, width: 200, height: 200 },
    [{ x: 288, y: 12, width: 705, height: 60 }, zoomWithMap, { ...panel, y: 84 }],
    { x: 164, y: 154 },
  ],
])(
  'PER-02 AK2: with panel and map open and the toolbar %s should stand aside right above the note',
  (_case, note, obstacles, expected) => {
    expect(placeBar(note, wide, { canvas: window, obstacles })).toEqual({
      ...expected,
      side: 'above',
    });
  },
);

it('PER-02 AK2: with nothing free but the selection itself should never stand below the toolbar', () => {
  const note = { x: 400, y: 100, width: 200, height: 120 };
  const top = { x: 100, y: 12, width: 800, height: 60 };
  const strip = { x: 100, y: 240, width: 800, height: 160 };

  const { x, y } = placeBar(note, bar, {
    canvas: { width: 1000, height: 400 },
    obstacles: [top, strip],
  });

  const placed = { x, y, ...bar };
  expect([top, strip].filter((area) => intersects(area, placed))).toEqual([]);
});

it('PER-02 AK2: with a selection that fills the canvas should move aside from a panel of full height', () => {
  const selection = { x: -50, y: -50, width: 1400, height: 900 };

  const place = placeBar(selection, wide, {
    canvas: window,
    obstacles: [{ ...panel, y: 0, height: 664 }],
  });

  expect(place).toEqual({ x: 164, y: 12, side: 'over' });
});

it('with only places away from the selection should stay at it', () => {
  const note = { x: 1060, y: 196, width: 200, height: 200 };
  const wall = { x: 700, y: 0, width: 580, height: 664 };

  const { x } = placeBar(note, bar, { canvas: window, obstacles: [wall] });

  expect(x).toBe(968);
});

it('with buttons below the selection should leave them free as well', () => {
  const selection = { x: 100, y: 48, width: 800, height: 400 };

  const { y } = placeBar(selection, bar, { canvas, obstacles: [toolbar] }, { reach: 92 });

  // Between the title and the lower edge, not on the buttons that follow.
  expect(y).toBeGreaterThanOrEqual(96);
  expect(y + bar.height).toBeLessThanOrEqual(448);
});

it('with no room left below should go above again', () => {
  const selection = { x: 400, y: 300, width: 200, height: 260 };

  expect(placeBar(selection, bar, { canvas, obstacles: [toolbar] }, { before: 'below' }).side).toBe(
    'above',
  );
});

it('with an object that just has room for its bar should put it above', () => {
  const selection = { x: 400, y: roomForBar, width: 200, height: 400 };

  expect(placeBar(selection, { ...bar, height: 56 }, { canvas, obstacles: [toolbar] }).side).toBe(
    'above',
  );
});

it.each([
  ['a corner still visible', { x: -190, y: -90, width: 200, height: 100 }, true],
  ['all of it to the left', { x: -210, y: 300, width: 200, height: 100 }, false],
  ['all of it below', { x: 300, y: 700, width: 200, height: 100 }, false],
])('with %s should know whether the selection is to be seen', (_case, selection, isVisible) => {
  expect(isWithin(selection, { x: 0, y: 0, ...canvas })).toBe(isVisible);
});

it.each([
  ['small plates below should keep its usual distance', 14, 256],
  ['large plates below should stand under them', 70, 302],
])('NOT-08 AK2, WRK-07 AK4: with %s', (_case, reach, y) => {
  const selection = { x: 400, y: 20, width: 200, height: 200 };

  expect(
    placeBar(withPlatesBelow(selection, reach), bar, { canvas, obstacles: [toolbar] }),
  ).toMatchObject({
    x: 350,
    y,
  });
});

const point = (x: number, y: number) => ({ x, y, width: 0, height: 0 });
const shapeAt = (x: number, y: number) => ({ x, y, width: 180, height: 120 });

it.each([
  [
    'a long level line should stand above its middle',
    { middle: point(500, 300), ends: [shapeAt(20, 240), shapeAt(800, 240)] },
    { x: 350, y: 240 },
  ],
  [
    'a label should leave it free',
    { middle: { x: 460, y: 289, width: 80, height: 22 }, ends: [] },
    { x: 350, y: 229 },
  ],
  [
    'objects close above and below should stand between them, beside the line',
    { middle: point(400, 300), ends: [shapeAt(310, 140), shapeAt(310, 340)] },
    { x: 412, y: 276 },
  ],
  [
    'objects close on both sides should stand above them',
    { middle: point(500, 300), ends: [shapeAt(280, 240), shapeAt(540, 240)] },
    { x: 350, y: 180 },
  ],
  [
    'a frame around the line should pay no attention to it',
    { middle: point(500, 300), ends: [{ x: 100, y: 50, width: 800, height: 500 }] },
    { x: 350, y: 240 },
  ],
  [
    'a free end where the bar would stand should stand above both',
    { middle: point(400, 590), ends: [point(300, 540), point(500, 590)] },
    { x: 250, y: 480 },
  ],
  [
    'its middle outside the canvas should stay inside',
    { middle: point(1400, 300), ends: [] },
    { x: 688, y: 240 },
  ],
])('OBJ-04 AK5: with a line and %s', (_case, line, place) => {
  expect(
    placeBarAtLine({ ...line, outline: line.middle, isUpright: false }, bar, {
      canvas,
      obstacles: [toolbar],
    }),
  ).toEqual(place);
});

it('OBJ-04 AK5: with a line from top to bottom should stand beside it', () => {
  const middle = point(400, 300);
  const line = { middle, outline: middle, ends: [], isUpright: true };

  expect(placeBarAtLine(line, bar, { canvas, obstacles: [toolbar] })).toEqual({ x: 412, y: 276 });
});

it.each([
  ['below a line that hangs down', { x: 300, y: 200, width: 400, height: 200 }, 400, 412],
  ['above a line that arches up', { x: 300, y: 300, width: 400, height: 200 }, 300, 240],
  ['next to its middle without room outside', { x: 300, y: 10, width: 400, height: 680 }, 400, 340],
])('OBJ-04 AK5: should stand %s', (_case, outline, middle, y) => {
  const line = { middle: point(500, middle), outline, ends: [], isUpright: false };

  expect(placeBarAtLine(line, bar, { canvas, obstacles: [toolbar] })).toEqual({ x: 350, y });
});

it('ZUS-02 AK2: with the name of somebody else above the selection should leave it free', () => {
  const name = { x: 400, y: 274, width: 90, height: 20 };

  const { y } = placeBar({ x: 400, y: 300, width: 200, height: 200 }, bar, {
    canvas,
    obstacles: [toolbar],
  });

  expect(y + bar.height).toBeLessThan(name.y);
});

it('OBJ-04 AK5: with a line clicked where the bar would stand should put it on the other side', () => {
  const middle = point(500, 300);
  const line = { middle, outline: middle, ends: [], isUpright: false };

  const place = placeBarAtLine(line, bar, {
    canvas,
    obstacles: [toolbar],
    clicked: { x: 500, y: 270 },
  });

  expect(place).toEqual({ x: 350, y: 312 });
});

it('with a selection that fills the canvas clicked at its upper edge should stand below the pointer', () => {
  const selection = { x: -50, y: -50, width: 1200, height: 900 };

  expect(
    placeBar(selection, bar, { canvas, obstacles: [toolbar], clicked: { x: 500, y: 30 } }),
  ).toMatchObject({
    x: 400,
    y: 42,
  });
});

it.each([
  ['a small object', { x: 480, y: 340, width: 16, height: 16 }],
  ['an object at the upper left corner', { x: -10, y: -10, width: 60, height: 40 }],
  ['an object at the lower right corner', { x: 960, y: 670, width: 60, height: 40 }],
  ['an object as high as the canvas', { x: 300, y: 5, width: 200, height: 690 }],
])('with %s should never lie where the pointer was, wherever that is', (_case, selection) => {
  const clicks = Array.from({ length: 101 * 71 }, (_, index) => ({
    x: (index % 101) * 10,
    y: Math.floor(index / 101) * 10,
  }));
  const line = { middle: selection, outline: selection, ends: [], isUpright: false };

  const covered = clicks.filter((click) =>
    [
      placeBar(selection, bar, { canvas, obstacles: [toolbar], clicked: click }),
      placeBarAtLine(line, bar, { canvas, obstacles: [toolbar], clicked: click }),
    ].some((place) => isWithin({ ...place, ...bar }, { ...click, width: 1, height: 1 })),
  );

  expect(covered).toEqual([]);
});

it.each([
  ['nothing clicked', null],
  ['the object clicked in its middle', { x: 160, y: 94 }],
])(
  'BAR-06 AK3: with 400 % zoom and %s should stand free between view and tools',
  (_case, clicked) => {
    const [view, tools] = [
      { x: 132, y: 12, width: 176, height: 48 },
      { x: 12, y: 128, width: 296, height: 60 },
    ];
    const note = { x: 60, y: 0, width: 200, height: 200 };
    const small = { width: 320, height: 200 };

    const place = placeBar(
      note,
      { width: 296, height: 48 },
      { canvas: small, obstacles: [view, tools], clicked },
    );

    expect(place).toEqual({ x: 12, y: 64, side: 'over' });
  },
);

it('BAR-06 AK3: with 400 % zoom and somebody writing should not stand on the text', () => {
  const obstacles = [
    { x: 132, y: 12, width: 176, height: 48 },
    { x: 12, y: 128, width: 296, height: 60 },
  ];
  const note = { x: 60, y: 0, width: 200, height: 200 };
  const [narrow, small] = [
    { width: 288, height: 48 },
    { width: 320, height: 200 },
  ];

  const place = placeBar(note, narrow, { canvas: small, obstacles }, { isWriting: true });

  expect(place).toEqual({ x: 16, y: 12, side: 'over' });
});

const sideways = { width: 844, height: 334 };
it.each([
  ['nothing in the way', sideways, [], 820],
  ['the toolbar on the left', sideways, [{ x: 12, y: 12, width: 92, height: 310 }], 716],
  ['the toolbar on the right', sideways, [{ x: 740, y: 12, width: 92, height: 310 }], 716],
  ['the toolbar at the bottom', sideways, [{ x: 41, y: 250, width: 763, height: 72 }], 820],
  ['room above and below', canvas, [{ x: 12, y: 100, width: 92, height: 500 }], 976],
  [
    'hardly anything left beside it',
    { width: 320, height: 124 },
    [{ x: 130, y: 12, width: 178, height: 48 }],
    296,
  ],
])('PER-02 AK2: with %s should be as wide as there is room', (_case, size, obstacles, width) => {
  expect(widthForBar(size, obstacles)).toBe(width);
});

it.each([
  ['left', { x: 12, y: 12, width: 92, height: 310 }, 116],
  ['right', { x: 740, y: 12, width: 92, height: 310 }, 12],
])(
  'PER-02 AK2: with a phone held sideways and the toolbar %s should stand beside it',
  (_case, upright, x) => {
    const fitting = { width: widthForBar(sideways, [upright]), height: 56 };

    const place = placeBar({ x: 300, y: 254, width: 200, height: 200 }, fitting, {
      canvas: sideways,
      obstacles: [upright],
    });

    expect(place).toEqual({ x, y: 162, side: 'above' });
  },
);

it('KI-261226-194324: with a text beside the toolbar should stand above both, not at the upper edge', () => {
  const text = { x: 36, y: 705, width: 74, height: 38 };
  const tools = { x: 161, y: 680, width: 723, height: 72 };
  const size = { width: 1180, height: 764 };

  const place = placeBar(text, { width: 288, height: 48 }, { canvas: size, obstacles: [tools] });

  expect(place).toEqual({ x: 12, y: 620, side: 'above' });
});

/** Three notes in a row and one below, almost as high as the canvas. */
const board = { width: 1280, height: 744 };
const tools = { x: 278, y: 660, width: 706, height: 72 };
const row = [146, 446, 746].map((x) => ({ x, y: 40, width: 208, height: 208 }));
const lone = { x: 296, y: 400, width: 208, height: 208 };
const four = { x: 142, y: 36, width: 816, height: 576 };
const long = { width: 696, height: 48 };

it('PER-02 AK2: with several objects as high as the canvas should stand between them', () => {
  const parts = [...row, lone];

  const { x, y } = placeBar(
    four,
    long,
    { canvas: board, obstacles: [tools] },
    { parts: () => parts },
  );

  expect(parts.filter((part) => intersects(part, { x, y, ...long }))).toEqual([]);
});

it('PER-02 AK2: with no gap between several objects should cover as little of them as possible', () => {
  const wall = [
    ...row,
    { x: 146, y: 252, width: 60, height: 140 },
    { x: 146, y: 400, width: 808, height: 208 },
  ];

  const { y } = placeBar(four, long, { canvas: board, obstacles: [tools] }, { parts: () => wall });

  // Only the narrow one lies there.
  expect(y).toBeGreaterThanOrEqual(248);
  expect(y + long.height).toBeLessThanOrEqual(400);
});

it.each([
  { x: 100, y: -300, width: 800, height: 850 },
  { x: 100, y: 20, width: 800, height: 900 },
  { x: 350, y: 40, width: 300, height: 500 },
])(
  'with a single object of $height px from $y px on should stand where it always does',
  (object) => {
    const usual = placeBar(object, bar, { canvas, obstacles: [toolbar] });

    expect(
      placeBar(object, bar, { canvas, obstacles: [toolbar] }, { parts: () => [object] }),
    ).toEqual(usual);
  },
);

it('with room beside the selection should not ask for its parts', () => {
  const parts = vi.fn(() => []);

  placeBar(
    { x: 400, y: 300, width: 200, height: 200 },
    bar,
    { canvas, obstacles: [toolbar] },
    { parts },
  );

  expect(parts).not.toHaveBeenCalled();
});
