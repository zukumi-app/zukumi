import type { FrameProps, ObjectOf } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { loadLaterParts } from '../later/index.ts';
import { nothingLaidOut, richText, testMeasure, testObject } from '../test-support.ts';
import { layoutText, plainParagraph } from '../text/index.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import { frameView } from './frame.ts';

await loadLaterParts();

function frame(props: Partial<FrameProps> = {}, title = ''): ObjectOf<'frame'> {
  // The kind is known here, which the common helper cannot say.
  return testObject('f', 'frame', { width: 400, height: 300, ...props }, title);
}

function draw(object: ObjectOf<'frame'>, title = ''): DrawItem[] {
  const paragraphs = richText(title).content.map(({ content }) => content?.[0]?.text ?? '');
  const place = frameView.textBox(object, 'text', [], { sizeOf: nothingLaidOut });
  const laidOut: LaidOutText = {
    paragraphs,
    boxWidth: place.width,
    layout: layoutText(paragraphs.map(plainParagraph), place, testMeasure, () => []),
  };
  return frameView.draw(object, {
    way: [],
    text: () => laidOut,
    expanded: false,
    sizeOf: nothingLaidOut,
    height: 0,
  });
}

function titlesOf(items: DrawItem[]): Extract<DrawItem, { type: 'text' }>[] {
  return items.filter((item) => item.type === 'text');
}

function hit(object: ObjectOf<'frame'>, x: number, y: number): string | null {
  return (
    frameView.hit(object, { x, y }, 6, { width: 0, height: 300, way: [], sizeOf: nothingLaidOut })
      ?.type ?? null
  );
}

describe('drawing double lines', () => {
  it('ZFL-04 AK4: with a double line around everything should draw the second within the frame', () => {
    const double = 'double' as const;
    const edges = { edgeTop: double, edgeRight: double, edgeBottom: double, edgeLeft: double };

    const [outer, inner] = draw(frame({ ...edges, corners: 'square', fill: 'mint' }));

    expect(outer).toMatchObject({
      fill: 'note-mint',
      path: [['M', 0, 0], ['L', 400, 0], {}, {}, ['Z']],
    });
    expect(inner).toMatchObject({ fill: null, path: [{}, ['L', 396, 4], {}, {}, ['Z']] });
  });

  it('ZFL-04 AK4: with two double sides should let their inner lines meet in the corner', () => {
    const edges = { edgeTop: 'double', edgeRight: 'double' } as const;

    const items = draw(frame({ ...edges, corners: 'square', fill: 'none' }));

    // One line for each other side, then both lines of the double ones.
    expect(items).toHaveLength(4);
    expect(items[3]).toMatchObject({
      path: [
        ['M', 0, 4],
        ['L', 396, 4],
        ['L', 396, 300],
      ],
    });
  });
});

describe('drawing', () => {
  it('OBJ-05: with a fill should draw it with the line of frames', () => {
    const [area] = draw(frame({ fill: 'mint' }));

    expect(area).toMatchObject({
      type: 'path',
      fill: 'note-mint',
      stroke: { color: 'frame-line', width: 1, style: 'solid' },
    });
  });

  it('OBJ-05: without a fill should leave the board visible', () => {
    expect(draw(frame({ fill: 'none' }))[0]).toMatchObject({ fill: null });
  });

  it('OBJ-05: with a title should place it above the frame', () => {
    const [title] = titlesOf(draw(frame(), 'Rückblick'));

    // One line of 34 and a gap of 8.
    expect(title).toMatchObject({ x: 0, y: -42, color: 'ink-soft' });
  });

  it('ZFL-03 AK2: with the board far away should draw the title larger, right above the frame', () => {
    const object = frame({}, 'Rückblick');
    const place = frameView.textBox(object, 'text', [], { sizeOf: nothingLaidOut, titleScale: 4 });
    const extent = frameView.extent?.(object, {
      width: 0,
      height: 300,
      way: [],
      sizeOf: nothingLaidOut,
      titleScale: 4,
    });

    // Its lower edge keeps its distance in relation to its size.
    const lowerEdge = (place.y + (place.height ?? 0)) * place.scale;
    expect(place.scale * 26).toBe(4 * 16);
    expect(lowerEdge).toBeCloseTo(-8 * place.scale);
    expect(extent?.y).toBe(place.y * place.scale);
    expect(place.width * place.scale).toBeLessThanOrEqual(object.props.width);
  });

  it('OBJ-05: with a title longer than the frame should show one line and three dots', () => {
    const [first, more, ...others] = titlesOf(draw(frame({ width: 189 }), 'Plan fürs Frühjahr'));

    // Up to 12 letters fit beside the dots.
    expect(first?.text.layout.lines).toMatchObject([{ start: 0, end: 9 }]);
    expect(more).toMatchObject({ x: 117, text: { paragraphs: ['…'] } });
    expect(others).toEqual([]);
  });

  it('OBJ-05: with a long title from right to left should put the dots right beside its line', () => {
    const narrow = frame({ width: 189, density: 'compact' });
    const [first, more] = titlesOf(draw(narrow, 'תוכנית לאביב הקרוב והבא'));

    // The box of the title is 16 narrower than the frame, and the dots are 16 wide.
    const start = 173 - (first?.text.layout.lines[0]?.width ?? 0) - 16;
    expect(more).toMatchObject({ x: start, text: { paragraphs: ['…'], boxWidth: 16 } });
  });

  it('OBJ-05: without a title should draw the frame only', () => {
    expect(draw(frame())).toHaveLength(1);
  });
});

describe('hits', () => {
  it('ZFL-04 AK4: with a point within the frame should leave it to the content', () => {
    expect(hit(frame({ fill: 'mint' }), 200, 150)).toBeNull();
  });

  it('ZFL-04 AK4: with a point at the edge should hit the frame', () => {
    expect([hit(frame(), 3, 150), hit(frame(), 200, 305)]).toEqual(['edge', 'edge']);
  });

  // In the middle of a corner with a radius of 72, the line lies 21 within both sides.
  it.each([
    ['on its line', 21, 'edge'],
    ['just within reach of the line', 25, 'edge'],
    ['where a square corner would be', 1, null],
    ['further within', 34, null],
  ])(
    'ZFL-04 AK4: with a very round corner and a point %s should hit what is seen',
    (_case, at, part) => {
      expect(hit(frame({ corners: 'rounder' }), at, at)).toBe(part);
    },
  );

  it.each([
    ['a usual line', {}, null],
    ['a chosen line, which is wider', { lineColor: 'blue' }, 'edge'],
  ] as const)('ZFL-04 AK4: with %s should reach from its own edge', (_case, props, part) => {
    expect(hit(frame(props), 6.8, 150)).toBe(part);
  });

  it.each([
    ['on the paper', 'mint', 'edge'],
    ['on the board', 'none', null],
  ] as const)('ZFL-04 AK4: with dashes %s should hit them where they lie', (_case, fill, part) => {
    const dashed = 'dashed' as const;
    const edges = { edgeTop: dashed, edgeRight: dashed, edgeBottom: dashed, edgeLeft: dashed };

    expect(hit(frame({ ...edges, fill }), 9.5, 150)).toBe(part);
  });

  it('ZFL-04 AK4: with a point on the title should hit the frame', () => {
    expect(hit(frame({}, 'Rückblick'), 40, -18)).toBe('body');
  });

  it('ZFL-04 AK4: with a point beside a short title should hit nothing', () => {
    expect(hit(frame({}, 'Rückblick'), 300, -18)).toBeNull();
  });
});

describe('hits with a look for one side', () => {
  it.each([
    ['round one', 21, 21, 'edge'],
    ['place beside a round one', 1, 1, null],
    ['square one', 1, 299, 'edge'],
  ])(
    'ZFL-04 AK4: with round corners above alone and a point at a %s should hit what is seen',
    (_case, x, y, part) => {
      expect(hit(frame({ corners: 'rounder', cornersAt: 'top' }), x, y)).toBe(part);
    },
  );

  it.each([
    ['the smooth line below', 200, 294, 'edge'],
    ['the board well within the smooth line below', 200, 288, null],
    ['the board well within the smooth line at the right', 388, 150, null],
    ['a valley of the teeth', 200, 14, 'edge'],
    ['the teeth close to a corner', 395, 14, 'edge'],
  ])(
    'ZFL-04 AK4: with teeth above alone and a point at %s should hit what is seen',
    (_case, x, y, part) => {
      for (const fill of ['none', 'mint'] as const) {
        expect(hit(frame({ edgeTop: 'zigzag', fill }), x, y)).toBe(part);
      }
    },
  );

  it('ZFL-04 AK4: with a point at the teeth and closer to a side without a line should hit the frame', () => {
    const teeth = { edgeTop: 'zigzag', edgeRight: 'none', fill: 'none' } as const;

    expect(hit(frame(teeth), 396, 14)).toBe('edge');
  });

  it.each([
    ['a side without a line', { fill: 'none' }, 398, null],
    ['the side with a line', { fill: 'none' }, 2, 'edge'],
    ['the end of the area', { fill: 'mint' }, 398, 'edge'],
  ] as const)(
    'ZFL-04 AK4: with a line on the left alone and a point at %s should hit what is seen',
    (_case, props, x, part) => {
      const open = { edgeTop: 'none', edgeRight: 'none', edgeBottom: 'none' } as const;

      expect(hit(frame({ ...open, ...props }), x, 150)).toBe(part);
    },
  );
});
